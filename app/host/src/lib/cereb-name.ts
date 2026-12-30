/** Cereb patch 0078: the interface's own copy names Cereb where upstream's text names its product.
    A path (`C:\Strata`), a repository (`Niko1221/Strata`), a command (`strata.py`) and a text that already tells Cereb from Strata are left as they are. */
const PRODUCT=/(?<![\w\\/.@-]|[\\/] )Strata(?![\w\\/]|[-.]\w| [\\/])/g;
/** A model that Strata made is still Strata's work: the English text says who made it, whatever the language shown. */
const MAKER=/\bStrata(?:[’']s (?:version|own conversion)| packs?)\b/;
const productName=(text:string,english:string)=>text.includes('Strata')&&!/\bCereb\b/.test(text)&&!MAKER.test(english)?text.replace(PRODUCT,'Cereb'):text;
/** Patch 0057: the mode the app calls "Ask first" is Manual in the menu, so every sentence says Manual. */
const MODE=/\bAsk first\b|Demander avant(?! d[\u2019'e])/g;
export const cerebName=(text:string,english=text)=>productName(text,english).replace(MODE,found=>found==='Ask first'?'Manual':'Manuel');
