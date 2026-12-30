// A browser worker in Node: the module at workerData.url with onmessage, postMessage, fetch of files and pictures without a decoder (grey).
import { parentPort, workerData } from 'node:worker_threads';
import './browser.mjs';
import '../../tools/headless-map.mjs';                       // bare 'three' resolves as in the page
globalThis.onmessage = null; globalThis.postMessage = (m, t) => parentPort.postMessage(m, t); parentPort.on('message', (data) => globalThis.onmessage({ data })); await import(workerData.url);
