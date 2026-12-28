import {showVolumePhotos,registerDraft} from './volume-photos.js';
// The queue is scoped independently of the editor so reviewing a different
// project never changes the worker's draft.
export function mountVolumeQueue(root,sb,context,refreshReports){
  let generation=0;
  const make=(tag,text)=>{
    const node=document.createElement(tag);
    node.textContent=text;
    return node;
  };
  function reset(){
    generation++;
    root.hidden=true;
    root.replaceChildren();
  }
  async function sync(){
    const previous=root.querySelector('select')?.value;
    reset();
    const {actor,role,projects}=context();
    if(!actor||!['owner','foreman','brigadier','worker'].includes(role)||!projects.length)return;
    const version=generation;
    const picker=make('select','');
    picker.setAttribute('aria-label','Об’єкт для перевірки розцінок');
    for(const project of projects)picker.add(new Option(project.name,project.id));
    if(projects.some(p=>p.id===previous))picker.value=previous;
    picker.onchange=sync;
    const project=picker.value;
    const valid=()=>version===generation&&actor===context().actor&&role===context().role&&
      context().projects.some(p=>p.id===project);
    const status=make('p','Завантаження…');
    status.setAttribute('role','status');
    const list=make('div','');
    const button=(text,click)=>{
      const node=make('button',text);
      node.type='button';
      node.onclick=click;
      return node;
    };
    root.append(make('h3','Обсяги та розцінки'),picker,button('Оновити чергу',sync),status,list);
    root.hidden=false;
    async function send(name,args){
      if(!valid()||list.inert)return;
      list.inert=true;
      status.textContent='Зберігаємо…';
      try{
        const {error,data}=await sb.rpc(name,{p_project:project,...args});
        if(error||data==null)throw error;
        if(!valid())return;
        if(name==='sbuild_transfer_volumes'){
          status.textContent='Звіт створено. Реєструємо збережені фото…';
          try{
            const pending=await sb.rpc('sbuild_volume_photos',{p_project:project,p_id:null});
            if(!pending.error&&Array.isArray(pending.data)){
              for(const photo of pending.data){
                if(!valid())return;
                if(photo.report&&data.includes(photo.report))await registerDraft(sb,project,photo,valid);
              }
            }
          }catch{
            // Transfer already committed. Unregistered drafts stay in the
            // retry list and block final approval on the server.
          }
          if(valid())await refreshReports();
        }
        if(valid())await sync();
      }catch(error){
        if(valid())status.textContent=error?.code==='40001'?'Дані змінилися. Оновіть чергу.':
          'Дію не підтверджено. Оновіть чергу перед повтором.';
      }finally{list.inert=false}
    }
    function field(box,label,value=''){
      const el=make('label',label);
      const input=document.createElement('input');
      input.value=value??'';
      el.append(input);
      box.append(el);
      return input;
    }
    function rate(box,row,side,title){
      if(row[side]!=null){
        box.append(make('p',title+' · погоджено '+row[side]+' грн'));
        return;
      }
      const input=field(box,title+' · грн за одиницю',row['suggested_'+side]);
      input.inputMode='decimal';
      input.readOnly=!row.request;
      let last;
      function confirmPrice(zero){
        const value=input.value.trim().replace(',','.');
        if(zero){
          if(!window.confirm(title+' — погодити саме 0 грн?'))return;
        }else if(!/^\d{1,10}(\.\d{1,2})?$/.test(value)||Number(value)<=0){
          status.textContent='Введіть додатну ціну з точністю до копійки або окремо погодьте нуль.';
          return;
        }
        const price=zero?'0':value;
        if(last?.p_price!==price)last={p_line:row.id,p_side:side,p_revision:row.revision,
          p_decision:crypto.randomUUID(),p_price:price,p_zero:zero};
        return send('sbuild_confirm_price',last);
      }
      if(row.request||Number(input.value)>0)box.append(button('Погодити · '+title,()=>confirmPrice(false)));
      if(row.request||input.value==='0')box.append(button('Погодити 0 грн · '+title,()=>confirmPrice(true)));
    }
    try{
      const {data,error}=await sb.rpc('sbuild_volume_queue',{p_project:project},{get:true});
      if(!valid())return;
      if(error||!Array.isArray(data))throw error;
      status.textContent=data.length?'Позицій у черзі — '+data.length:'Черга порожня';
      const groups=new Map(),slots=new Map();
      for(const row of data){
        const key=JSON.stringify([row.author,row.request??row.id]);
        if(!groups.has(key))groups.set(key,[]);
        groups.get(key).push(row);
      }
      for(const rows of groups.values()){
        const box=make('article','');
        const first=rows[0];
        box.append(make('strong',[first.name,first.zone,first.date].filter(Boolean).join(' · ')+(first.request?' · заявка':' · підтвердження записаних цін')));
        if(first.reason)box.append(make('p','Повернуто — '+first.reason));
        for(const row of rows){
          box.append(make('p',row.description+' · '+row.quantity+' '+row.unit));
          if(row.request&&row.author===actor){
            const slot=make('div','');
            box.append(slot);
            slots.set(row.id,{box:slot,revision:row.revision});
          }
          const params={p_line:row.id,p_revision:row.revision};
          if(row.reason&&actor===row.author){
            const desc=field(box,'Опис роботи',row.description);
            const qty=field(box,'Обсяг',row.quantity);
            qty.inputMode='decimal';
            box.append(button('Виправити і подати групу повторно',()=>send('sbuild_review_volume',
              {...params,p_reason:null,p_description:desc.value,p_quantity:qty.value.replace(',','.')})));
          }else if(!row.reason&&role==='owner'){
            rate(box,row,'worker','Робітник');
            rate(box,row,'client','Замовник');
          }
        }
        if(first.reason||!first.request){list.append(box);continue}
        if(first.canReturn){
          const reason=field(box,'Причина повернення групи');
          box.append(button('Повернути на виправлення',()=>{
            if(!reason.value.trim())return reason.focus();
            return send('sbuild_review_volume',{p_line:first.id,p_revision:first.revision,
              p_reason:reason.value.trim(),p_description:null,p_quantity:null});
          }));
        }
        if(rows.every(r=>r.ready)){
          if(actor===first.author)box.append(button('Передати на погодження робіт',()=>send('sbuild_transfer_volumes',
            {p_request:first.request,p_revision:first.revision})));
          else box.append(make('p','Ціни погоджено. Автор може передати роботи на перевірку.'));
        }else box.append(make('p','Очікує погодження цін директором'));
        list.append(box);
      }
      await showVolumePhotos({sb,project,valid,sync,list,status,button,make,slots}).catch(()=>{
        if(valid())list.append(make('p','Не вдалося отримати чернетки фото.'));
      });
    }catch{
      if(valid())status.textContent='Черга недоступна. Повторіть завантаження.';
    }
  }
  return {sync,reset};
}
