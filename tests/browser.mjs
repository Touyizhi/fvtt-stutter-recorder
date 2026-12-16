import {createRequire} from "node:module";
import {resolve, sep} from "node:path";
import {pathToFileURL} from "node:url";

// Test either a checkout or a freshly extracted install ZIP.
export const moduleRoot=process.env.FSR_MODULE_PATH
  ?pathToFileURL(resolve(process.env.FSR_MODULE_PATH)+sep):new URL("../",import.meta.url);
const deps=process.env.FSR_BROWSER_DEPS;
export const {chromium}=createRequire(deps?resolve(deps,"package.json"):import.meta.url)("playwright");
