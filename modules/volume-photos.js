// Draft bytes stay behind author-only RPCs. A successful Storage upload by
// itself never marks a work photo accepted or satisfies a recheck.
const stages={before:'До початку',during:'У процесі',after:'Після завершення',hidden_before_close:'Приховані роботи до закриття'};

const subjects={electrical_wiring:'Електропроводка',plumbing_communications:'Сантехніка',waterproofing:'Гідроізоляція'};

async function jpeg(file){
  if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>15728640)
    throw Error('Виберіть JPG, PNG або WebP до 15 МБ.');
  const image=await createImageBitmap(file);
  try{
    const scale=Math.min(1,1920/Math.max(image.width,image.height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(image.width*scale));
    canvas.height=Math.max(1,Math.round(image.height*scale));
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
    const data=canvas.toDataURL('image/jpeg',0.85).split(',')[1];
    if(!data||data.length>2796204)throw Error('Зменште розмір зображення.');
    return data;
  }finally{image.close()}
}

export async function registerDraft(sb,project,draft,valid){
  if(!draft.report||draft.report!==draft.line||!valid())throw Error('Звіт недоступний.');
  const {data,error}=await sb.rpc('sbuild_volume_photos',{p_project:project,p_id:draft.id});
  const saved=data?.[0];
  if(error||!valid()||saved?.id!==draft.id||saved.report!==draft.report||!saved.jpeg)
    throw Error('Оновіть список чернеток.');
  const bytes=Uint8Array.from(atob(saved.jpeg),c=>c.charCodeAt(0));
  const path=project+'/'+draft.report+'/'+draft.id+'.jpg';
  const bucket=sb.storage.from('sbuild-work-photos');
  const upload=await bucket.upload(path,new Blob([bytes],{type:'image/jpeg'}),{contentType:'image/jpeg',upsert:false});
  if(!valid())return;
  // A previous attempt may have uploaded the object and lost the response.
  // Never overwrite an object. Compare its contents before registration.
  const stored=await bucket.download(path);
  if(stored.error||stored.data?.size!==bytes.length)
    throw Error(upload.error?'Завантаження не підтверджено. Повторіть.':'Не вдалося перевірити фото.');
  const copy=new Uint8Array(await stored.data.arrayBuffer());
  if(!copy.every((byte,i)=>byte===bytes[i]))throw Error('Вміст файлу не відповідає чернетці.');
  if(!valid())return;
  const result=await sb.rpc('sbuild_register_volume_photo',{p_project:project,p_id:draft.id});
  if(result.error||!result.data)throw Error('Фото збережено в чернетці. Повторіть реєстрацію.');
  return result.data;
}

export async function showVolumePhotos({sb,project,valid,sync,list,status,button,make,slots}){
  const {data,error}=await sb.rpc('sbuild_volume_photos',{p_project:project,p_id:null});
  if(!valid())return;
  if(error||!Array.isArray(data)){
    list.append(make('p','Фото в чернетках тимчасово недоступні.'));
    return;
  }
  async function perform(action){
    if(!valid()||list.inert)return;
    list.inert=true;
    status.textContent='Збереження фото…';
    try{
      await action();
      if(valid())await sync();
    }catch(e){
      if(valid())status.textContent=e.message||'Перевірте чернетки та повторіть.';
    }finally{list.inert=false}
  }
  for(const [line,{box,revision}] of slots){
    const picker=make('select','');
    picker.setAttribute('aria-label','Етап фото');
    for(const [key,text] of Object.entries(stages))picker.add(new Option(text,key));
    const subject=make('select','');
    subject.setAttribute('aria-label','Вид прихованих робіт');
    subject.add(new Option('Без категорії',''));
    for(const [key,text] of Object.entries(subjects))subject.add(new Option(text,key));
    subject.hidden=true;
    const input=document.createElement('input');
    input.type='file';
    input.accept='image/jpeg,image/png,image/webp';
    input.setAttribute('aria-label','Фото роботи');
    let id=crypto.randomUUID();
    picker.onchange=subject.onchange=input.onchange=()=>{
      id=crypto.randomUUID();
      subject.hidden=picker.value!=='hidden_before_close';
    };
    box.append(picker,subject,input,button('Зберегти фото в чернетці',()=>perform(async()=>{
      const encoded=await jpeg(input.files[0]);
      if(!valid())return;
      const saved=await sb.rpc('sbuild_stage_volume_photo',{p_id:id,p_project:project,p_line:line,
        p_revision:revision,p_stage:picker.value,p_jpeg:encoded,p_subject:subject.hidden?null:subject.value||null});
      if(saved.error||saved.data!==id)throw Error('Чернетку не підтверджено. Оновіть список перед повтором.');
    })));
  }
  for(const draft of data){
    const parent=slots.get(draft.line)?.box??list;
    parent.append(make('p','Фото · '+(subjects[draft.subject]||stages[draft.stage])+' · '+draft.line.slice(0,8)+' · версія '+draft.revision));
    if(draft.report)parent.append(button('Зареєструвати фото у звіті',()=>perform(()=>registerDraft(sb,project,draft,valid))));
  }
}
