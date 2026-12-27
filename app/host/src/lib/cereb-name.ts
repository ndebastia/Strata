/** Cereb patch 0078: the interface's own copy names Cereb where upstream's text names its product.
    A path (`C:\Strata`), a repository (`Niko1221/Strata`), a command (`strata.py`) and a text that already tells Cereb from Strata are left as they are. */
const PRODUCT=/(?<![\w\\/.@-]|[\\/] )Strata(?![\w\\/]|[-.]\w| [\\/])/g;
export const cerebName=(text:string)=>text.includes('Strata')&&!/\bCereb\b/.test(text)?text.replace(PRODUCT,'Cereb'):text;
