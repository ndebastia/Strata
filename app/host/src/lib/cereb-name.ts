/** Cereb patch 0078: the interface's own copy names Cereb where upstream's text names its product.
    A path (`C:\Strata`), a repository (`Niko1221/Strata`), a command (`strata.py`) and a text that already tells Cereb from Strata are left as they are. */
const PRODUCT=/(?<![\w\\/.@-]|[\\/] )Strata(?![\w\\/]|[-.]\w| [\\/])/g;
/** A model that Strata made is still Strata's work: the English text says who made it, whatever the language shown. */
const MAKER=/\bStrata(?:[’']s (?:version|own conversion)| packs?)\b/;
export const cerebName=(text:string,english=text)=>text.includes('Strata')&&!/\bCereb\b/.test(text)&&!MAKER.test(english)?text.replace(PRODUCT,'Cereb'):text;
