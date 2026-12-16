const documentation = Object.freeze([
  Object.freeze({name:'Mapei',aliases:Object.freeze(['mapei','мапей']),url:'https://www.mapei.com/it/en/tools-and-downloads/documentation/products-library'}),
  Object.freeze({name:'Baumit',aliases:Object.freeze(['baumit','бауміт','баумит']),url:'https://baumit.ua/produkti'}),
  Object.freeze({name:'Ceresit',aliases:Object.freeze(['ceresit','церезіт','церезит']),url:'https://www.ceresit.ua/documents.html'}),
  Object.freeze({name:'Knauf',aliases:Object.freeze(['knauf','кнауф']),url:'https://knauf.com/uk-UA/tools/download-center?language%5B0%5D=uk'}),
  Object.freeze({name:'Sika',aliases:Object.freeze(['sika','сіка','сика']),url:'https://ukr.sika.com/uk/documents-resources/pds.html'}),
]);

const fold=value=>value.toLocaleLowerCase('uk').normalize('NFD').replace(/\p{M}/gu,'');

export function manufacturerDocumentationForQuery(query) {
  if(typeof query!=='string'||query.length>100||/https?:|[\/@]/i.test(query))return null;
  const words=query.toLocaleLowerCase('uk-UA').normalize('NFD').replace(/\p{M}/gu,'').match(/[\p{L}\p{N}]+/gu)||[];
  const matches=documentation.filter(item=>item.aliases.some(alias=>words.includes(fold(alias))));
  return matches.length===1 ? { name:matches[0].name, url:matches[0].url } : null;
}

export function renderManufacturerDirectory(root,query) {
  if(!root || !query) return;
  const doc=root.ownerDocument;
  function render() {
    root.replaceChildren();
    const portal=manufacturerDocumentationForQuery(query.value);
    if(!portal)return;
    const p=doc.createElement('p'), a=doc.createElement('a');
    a.textContent='Документи виробника '+portal.name;
    a.href=portal.url;a.target='_blank';a.rel='noopener noreferrer';
    p.append(a,' · Якщо потрібної позиції немає у довіднику, введіть назву вручну на сайті виробника. Звірте редакцію технічного листа і ринок постачання.');
    root.append(p);
  }
  query.addEventListener('input',render);
  render();
}
