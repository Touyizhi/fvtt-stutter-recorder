import {readFileSync} from "node:fs";

export function dictionary(lang,root=new URL("../",import.meta.url)){
  const read=name=>JSON.parse(readFileSync(new URL(name,root),"utf8"));
  const languages=read("module.json").languages;
  const load=code=>{
    const path=languages.find(item=>item.lang===code)?.path;
    return path?read(path):{};
  };
  return {lang,translations:load(lang),fallback:lang==="en"?{}:load("en")};
}

// Same lookup, English fallback and brace substitution as V13 Localization.
// Self-contained so Playwright can run it with the packaged catalogs.
export function setLanguage({lang,translations,fallback}){
  const get=(object,key)=>key.split(".").reduce((v,k)=>v?.[k],object);
  const game=globalThis.game??={};
  game.i18n={
    lang,translations,
    has(key,allowFallback=true){
      return typeof get(translations,key)==="string"||(allowFallback&&typeof get(fallback,key)==="string");
    },
    localize(key){return get(translations,key)??get(fallback,key)??key},
    format(key,data){return this.localize(key).replace(/{([^}]+)}/g,(_,name)=>data[name])}
  };
  if(globalThis.document?.documentElement)document.documentElement.lang=lang;
}
