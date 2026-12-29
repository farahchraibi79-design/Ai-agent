- Sky (`www/assets/sky/*.webp`): cloud layers cut from the "pure sky" HDRIs *Kloofendal 48d Partly Cloudy*, *Rocky Ridge*, *Table Mountain 2*, *Kloppenheim 06* by Greg Zaal, Jarod Guest and contributors, Poly Haven, CC0 (polyhaven.com).
- Night sky (`www/assets/sky/stars.bin`, `milkyway.webp`): data of d3-celestial 0.7 by Olaf Frohn, BSD-3-Clause (stars from the XHIP catalogue).
- Resort props (`www/assets/props/models.bin`, `albedo.webp`, `surface.webp`): modelled and synthesised for the game by `tools/props/*.py`, no third-party source. Lettering of signs and banners: *Barlow Condensed* by Jeremy Tribby and contributors, SIL Open Font License 1.1 (`www/assets/props/signs-*.woff2`, subset; licence in `www/assets/props/OFL.txt`).

## Interface
* Typeface **Archivo** (variable, weight and width axes; subset to Latin in `www/assets/ui/fonts/archivo.woff2`), © 2020 The Archivo Project Authors
  (https://github.com/Omnibus-Type/Archivo), SIL Open Font License 1.1, licence text in `www/assets/ui/fonts/OFL.txt`. The outlines of the wordmark are derived from it.
* Icons, medals, wordmark and app mark: drawn for the game.
* `www/assets/ui/relief-*.webp` and `still-*.webp`: baked or photographed from the game's own maps (`tools/ui/`), same sources as the mountains.

## Sound, music and snow particles
* Every sound (`www/assets/audio/`), the score included, is synthesised for the game by `tools/audio/*.py` (numpy): no recording, sample or third-party source.
* Particle atlas (`www/assets/fx/snow_*.webp`): volumetric renders made by `tools/fx/bake_atlas.py`, no third-party source.

## Mountains (`www/assets/maps/*`, baked by `tools/geo/`)
All sources allow commercial redistribution with attribution; the short form is in every `map.json` (`attribution`) and must stay visible in the game's credits.
* Terrain models, read from the **Mapterhorn** mosaic (mapterhorn.com, hosted on Source Cooperative):
  * France: *RGE ALTI® 1 m* and *MNT LiDAR HD*, © IGN, Licence Ouverte / Etalab 2.0.
  * Switzerland: *swissALTI3D*, © Federal Office of Topography swisstopo, open government data.
  * Italy: *DTM*, extracted from the Modello Digitale del Terreno of Regione Autonoma Valle d'Aosta, and *DTM 5*, Regione Piemonte, CC BY 4.0.
  * Austria and Bavaria: *ALS-DGM*, © BEV; *DEM Austria*, geoland.at; *DGM 1 m*, Land Salzburg; *DGM1*, Bayerische Vermessungsverwaltung (geodaten.bayern.de), CC BY 4.0.
* Horizon beyond 16 km: Copernicus DEM GLO-30, © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved.
* Ground colour and masks: contains modified Copernicus Sentinel data 2021, 2022 and 2023 (Sentinel-2 L2A).
* Trees: *High Resolution Canopy Height Maps*, © Meta and World Resources Institute, CC BY 4.0.
* The groomed runs, courses, lifts and buildings are designed for the game; piste and course names are fictional.

## Snow and terrain
* Snow, ice, rock and forest detail (`www/assets/snow/`): synthesised for the game by `tools/snow/gen_textures.py`, no third-party source.

## Skier
* Body, face shape and skin weights (`www/assets/skier/*.glb`): derived from the MakeHuman base mesh `hm08`, morph targets and default rig weights, © 2020-2021 Data Collection AB, Joel Palmius, Jonas Hauquier, released as CC0 1.0 (makehumancommunity.org). Clothing, boots, helmet, goggles, gloves, backpack, skis, poles and every texture: modelled, draped and baked for the game by `tools/skier/*.py`, no third-party source.

## Forest and rocks
* Trees, needle sprays, bark, bushes, stumps, boulders and outcrops (`www/assets/nature/`): grown, sculpted, rendered and baked for the game by `tools/nature/*.py` (Blender, Cycles), no third-party source.

## Avalanche
* Powder billows (`www/assets/modes/billows.webp`): modelled and baked for the game by `tools/modes/bake_billows.py`, no third-party source.
