import { localizedUi } from './app-language.js';

const documentation = Object.freeze([
  Object.freeze({name:'Mapei',aliases:Object.freeze(['mapei','мапей']),url:'https://www.mapei.com/it/en/tools-and-downloads/documentation/products-library'}),
  Object.freeze({name:'Baumit',aliases:Object.freeze(['baumit','бауміт','баумит']),url:'https://baumit.ua/produkti'}),
  Object.freeze({name:'Ceresit',aliases:Object.freeze(['ceresit','церезіт','церезит']),url:'https://www.ceresit.ua/documents.html'}),
  Object.freeze({name:'Knauf',aliases:Object.freeze(['knauf','кнауф']),url:'https://knauf.com/uk-UA/tools/download-center?language%5B0%5D=uk'}),
  Object.freeze({name:'Sika',aliases:Object.freeze(['sika','сіка','сика']),url:'https://ukr.sika.com/uk/documents-resources/pds.html'}),
  Object.freeze({name:'Knauf Insulation',aliases:Object.freeze(['knauf insulation','кнауф інсулейшн','кнауф инсулейшн']),url:'https://knauf.com/uk-UA/tools/download-center?division%5B0%5D=Knauf+Insulation&language%5B0%5D=uk'}),
  Object.freeze({name:'JUTA',aliases:Object.freeze(['juta','юта','jutadach','jutafol']),url:'https://eshop.juta.cz/produkty'}),
  Object.freeze({name:'Śnieżka',aliases:Object.freeze(['śnieżka','снєжка','снежка','acryl putz']),url:'https://www.sniezka.ua/vyroby'}),
  Object.freeze({name:'Caparol',aliases:Object.freeze(['caparol','капарол']),url:'https://www.caparol.ua/produkti'}),
  Object.freeze({name:'Farbex',aliases:Object.freeze(['farbex','фарбекс']),url:'https://farbex.ua/catalog-products/'}),
]);

const tokens=value=>value.normalize('NFKC').toLocaleLowerCase('uk-UA').normalize('NFD')
  .replace(/\p{M}/gu,'').match(/[\p{L}\p{N}]+/gu)||[];
const aliases=documentation.flatMap(item=>item.aliases.map(alias=>({item,words:tokens(alias)})))
  .sort((a,b)=>b.words.length-a.words.length);

export function manufacturerDocumentationForQuery(query) {
  if(typeof query!=='string'||query.length>100||/https?:|[\/@]/i.test(query))return null;
  const words=tokens(query), matches=new Set();
  for(let offset=0;offset<words.length;){
    const match=aliases.find(alias=>alias.words.every((word,index)=>words[offset+index]===word));
    if(!match){offset++;continue;}
    // An explicit division consumes its full name; a separate brand mention
    // elsewhere remains ambiguous instead of choosing a potentially wrong sheet.
    matches.add(match.item);
    offset+=match.words.length;
  }
  if(matches.size!==1)return null;
  const [{ name,url }]=matches;
  return { name,url };
}

export function renderManufacturerDirectory(root,query) {
  if(!root || !query) return;
  const doc=root.ownerDocument;
  const ui=localizedUi(doc,'manufacturerDocs');
  function render() {
    root.replaceChildren();
    const portal=manufacturerDocumentationForQuery(query.value);
    if(!portal)return;
    const p=doc.createElement('p'), a=doc.createElement('a');
    ui.text(a,'portal',{name:portal.name});
    a.href=portal.url;a.target='_blank';a.rel='noopener noreferrer';
    const note=doc.createElement('span');
    ui.text(note,'marketNote');
    p.append(a,' · ',note);
    root.append(p);
  }
  query.addEventListener('input',render);
  render();
}
