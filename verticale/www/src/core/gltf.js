/** Models asked from three's own loader by address go through core/bytes.js like every other binary file (and may be gzip archives, whatever their name). */
import * as THREE from 'three';
import { GLTFLoader } from '../../vendor/three/addons/loaders/GLTFLoader.js';
import { unpacked } from './bytes.js';
GLTFLoader.prototype.load = function (url, onLoad, _progress, onError = (e) => console.error(e)) { unpacked(url).then((b) => this.parse(b, THREE.LoaderUtils.extractUrlBase(url), onLoad, onError)).catch(onError); };
