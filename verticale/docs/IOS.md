# Verticale sur iPhone et iPad

Le dossier `ios/` contient l'application native : un projet Xcode sans aucune dépendance, qui embarque le dossier `www/` tel quel (il n'est
jamais recopié : une modification du jeu est prise en compte à la compilation suivante) et lui ajoute ce qu'une page web n'a pas : vibrations
Core Haptics, pilotage par inclinaison, sauvegarde protégée, Game Center, partage de photos, gestion de la chauffe.

Compatible iOS et iPadOS 17 et suivants. Xcode 26 ou plus récent est nécessaire pour compiler.

## Ce qu'il faut, honnêtement

| Pour… | Mac avec Xcode | Compte Apple gratuit | Apple Developer Program (99 $ par an) |
|---|---|---|---|
| Jouer dans un navigateur | non | non | non |
| L'installer sur votre iPhone, pour 7 jours à la fois | oui | suffit | non |
| L'installer sur votre iPhone pour un an, TestFlight, Game Center | oui | non | oui |
| Le publier sur l'App Store | oui | non | oui |

Personne ne peut faire à votre place : créer le compte Apple, payer l'adhésion, accepter les contrats, choisir l'équipe de signature,
remplir la fiche App Store et appuyer sur « Soumettre ». Tout le reste est prêt dans le projet.

## Installer le jeu sur son iPhone

1. Sur le Mac, installer Xcode depuis l'App Store et l'ouvrir une fois (il propose de télécharger la plateforme iOS : accepter).
2. Récupérer le dépôt, puis ouvrir `verticale/ios/Verticale.xcodeproj`.
3. **Xcode > Settings > Accounts > +** : ajouter son compte Apple.
4. Dans `Config/App.xcconfig`, remplacer `PRODUCT_BUNDLE_IDENTIFIER` par un identifiant à soi, par exemple `com.votrenom.verticale`.
   C'est obligatoire avec un compte gratuit : un identifiant déjà réservé par quelqu'un d'autre est refusé.
5. Cliquer sur le projet (icône bleue), cible **Verticale**, onglet **Signing & Capabilities**, puis choisir son nom dans **Team**.
6. Brancher l'iPhone, accepter « Faire confiance à cet ordinateur ». Sur l'iPhone, activer **Réglages > Confidentialité et sécurité >
   Mode développeur**, puis redémarrer (l'option n'apparaît qu'après un premier branchement à Xcode).
7. Choisir l'iPhone en haut de la fenêtre et appuyer sur **▶**.
8. Au premier lancement avec un compte gratuit, iOS bloque l'app : **Réglages > Général > VPN et gestion de l'appareil**, choisir le compte,
   **Faire confiance**.

Avec un compte gratuit, l'app cesse de s'ouvrir au bout de 7 jours : il suffit de rebrancher l'iPhone et d'appuyer de nouveau sur ▶
(la progression est conservée). Apple limite aussi à trois le nombre d'apps installées de cette façon.

Pour essayer la vraie fluidité, compiler en **Release** : *Product > Scheme > Edit Scheme > Run > Build Configuration > Release*.
La version Debug est un peu plus lente et envoie la console du jeu à Xcode.

### Sans Mac

Chaque passage du workflow GitHub « Verticale iOS » produit `Verticale-unsigned.ipa`. Ce fichier n'est **pas signé** : l'iPhone le refuse tel
quel. Des outils tiers (Sideloadly ou AltStore, sous Windows ou macOS) peuvent le signer avec votre compte Apple gratuit et l'installer, avec la même
limite de 7 jours. Ils ne viennent pas d'Apple et vous demandent vos identifiants : à vous de juger, de préférence avec un compte Apple secondaire.

### Dans le simulateur

Choisir un iPhone simulé dans Xcode, puis ▶. Pas de vibration ni d'inclinaison, et des images par seconde sans rapport avec un vrai iPhone.
Pour inspecter la page : Safari (sur le Mac) > menu Développement > Simulateur ou iPhone > Verticale. Cela n'existe qu'en Debug.

## Publier sur l'App Store

1. S'inscrire à l'[Apple Developer Program](https://developer.apple.com/programs/) (pièce d'identité, paiement, souvent un ou deux jours d'attente).
2. Dans `Config/App.xcconfig` : identifiant définitif (il ne pourra plus changer après le premier envoi) et `DEVELOPMENT_TEAM`.
3. Sur [App Store Connect](https://appstoreconnect.apple.com) : **Apps > +**, plateforme iOS, langue principale français, même identifiant.
   Vérifier avant que le nom « Verticale » est libre, sur l'App Store et comme marque ; sinon ajouter un sous-titre au nom. Voir aussi
   « Noms des stations » plus bas.
4. Dans Xcode, choisir **Any iOS Device**, puis **Product > Archive**, **Distribute App > App Store Connect > Upload**. À chaque nouvel envoi,
   augmenter `CURRENT_PROJECT_VERSION`.
5. Essayer d'abord avec **TestFlight** sur un vrai iPhone et un vrai iPad.
6. Remplir la fiche :
   * captures d'écran : au moins une pour iPhone (1206 × 2622 ou 2622 × 1206 convient) et une pour iPad 13 pouces (2064 × 2752 ou 2752 × 2064) ;
   * description, mots-clés, catégorie Jeux (Sport, Course), adresse d'assistance ;
   * **adresse d'une politique de confidentialité** : obligatoire même si le jeu ne collecte rien (voir « Politique de confidentialité » plus bas) ;
   * confidentialité de l'app : « Aucune donnée collectée » (exact : le jeu ne contacte aucun serveur ; à revoir si vous ajoutez des statistiques ou
     de la publicité) ;
   * questionnaire d'âge : ni violence ni achat ;
   * chiffrement : la réponse est déjà dans l'app (`ITSAppUsesNonExemptEncryption` = non) ;
   * Union européenne : déclarer si vous êtes « professionnel » au sens du DSA, sans quoi l'app n'y est pas distribuée.
7. **Ajouter à la vérification**. Réponse habituelle en un à trois jours. Un refus n'est pas rare au premier envoi ; il est toujours motivé et se corrige.

Déjà réglé dans le projet : manifeste de confidentialité (`PrivacyInfo.xcprivacy`), écran de lancement, icône claire, sombre et teintée,
textes d'autorisation en français et en anglais, toutes les orientations et le redimensionnement sur iPad, manettes de jeu.

### Politique de confidentialité

Apple la demande à **deux** endroits (règle 5.1.1 (i)) : dans la fiche App Store Connect, sous forme d'adresse web, et dans l'app.

* Dans l'app, c'est fait : **Réglages > Confidentialité**. Le texte est dans `www/src/ui/screens/privacy.js`. Il décrit ce que fait le code (pas de compte, pas
  de suivi, sauvegarde sur l'appareil, Game Center seulement s'il est activé) : le modifier si vous ajoutez des statistiques, de la publicité ou un serveur.
* Sur le web, c'est à vous de le faire : publier le même texte à une adresse publique en `https`, avec **votre** nom d'éditeur et **votre** contact (une
  adresse e-mail suffit). Une page statique gratuite convient. Mettre cette adresse dans App Store Connect.
* Puis remplir `www/assets/ui/editor.json` : `contact` (le texte affiché dans l'app) et `policy` (l'adresse de la page). Tant que ces deux champs sont vides,
  l'app affiche la politique sans contact ; aucun contact n'a été inventé à votre place. Les remplir avant l'envoi : un joueur doit pouvoir vous joindre.

### Noms des stations

Le jeu nomme trois lieux réels : Chamonix, Zermatt et Kitzbühel, avec leurs sommets. C'est un usage géographique : les pistes et les épreuves portent des noms
inventés, et l'écran « Crédits et sources » dit que le jeu est sans lien avec les stations. Certaines protègent pourtant leur nom : l'office de tourisme de
Zermatt a déposé « Matterhorn » et des marques « Zermatt Matterhorn », et a obtenu que des entreprises cessent de s'en servir
([son communiqué](https://www.zermatt.ch/en/Media/News/Zermatt-Tourism/Zermatt-Matterhorn-defends-its-trademark)). Par prudence, et ceci n'est pas un avis juridique :

* aucun nom de station ou de sommet dans le nom de l'app, le sous-titre, l'icône et les mots-clés ; dans la description, une phrase factuelle suffit ;
* ni logo, ni plan des pistes, ni nom de course officielle, dans le jeu comme sur les captures d'écran ;
* avant une version **payante** ou avec achats, faire vérifier les trois noms (bases de l'INPI, de l'IGE/IPI suisse et de l'EUIPO), idéalement par un conseil en
  propriété industrielle. S'il faut renoncer à un nom, il se trouve à trois endroits : `www/src/modes/catalog.js`, `tools/geo/sites.py` et le début de `www/assets/maps/<id>/map.json`.

### Game Center (facultatif, compte payant)

1. App Store Connect > l'app > **Game Center** : créer les classements et les succès ci-dessous. Les identifiants doivent être copiés à la lettre ; Apple ne
   permet plus de les changer ensuite. Pour un temps, choisir le format « Temps écoulé, au centième », ordre croissant ; pour des points, « Entier », ordre
   décroissant. Vous pouvez n'en créer qu'une partie (les neuf courses, par exemple) : ce qui manque est ignoré sans que le joueur le voie. Chaque succès
   demande une image de 1024 × 1024 pixels.
2. `Config/App.xcconfig` : `GAME_CENTER_ENABLED = YES`, et enlever `//` devant `CODE_SIGN_ENTITLEMENTS`.

Tant que ce n'est pas fait, l'app n'en parle jamais au joueur, et la page « Confidentialité » dit que Game Center n'est pas utilisé.

Les tableaux viennent de `node tools/gamecenter.mjs` (code : `www/src/modes/gamecenter.js`). Les duels n'ont pas de classement.

| Succès | Identifiant | Condition | Points |
|---|---|---|---|
| Première descente | `verticale.premiere_descente` | Finir une descente | 10 |
| Élève appliqué | `verticale.ecole` | Réussir les cinq exercices de l’école de ski | 20 |
| Cent à l’heure | `verticale.cent_kmh` | Dépasser 100 km/h | 30 |
| Premier or | `verticale.premier_or` | Gagner une médaille d’or en course | 50 |
| Plus vite que la neige | `verticale.vallee` | Atteindre la vallée devant l’avalanche | 50 |
| Sans complexe | `verticale.duel_expert` | Battre Aksel en duel | 80 |
| Grand tour | `verticale.trois_montagnes` | Gagner une médaille sur chacune des trois montagnes | 60 |
| L’Everest à l’envers | `verticale.everest` | Descendre 8 849 m de dénivelé en tout | 60 |

<details>
<summary>Les classements (32)</summary>

| Classement | Identifiant | Format et ordre |
|---|---|---|
| Chamonix, Géant de Charlanon | `chamonix.gs1` | temps, au centième, croissant |
| Chamonix, Slalom des Aiguilles | `chamonix.sl1` | temps, au centième, croissant |
| Chamonix, Descente de la Verticale | `chamonix.dh1` | temps, au centième, croissant |
| Chamonix, Snowpark de Planpraz | `chamonix.park1` | entier, décroissant |
| Chamonix, Descente libre, La Grande Verticale | `chamonix.free_nants` | entier, décroissant |
| Chamonix, Descente libre, Combe de Charlanon | `chamonix.free_charlanon` | entier, décroissant |
| Chamonix, Descente libre, Le Mur des Aiguilles | `chamonix.free_mur` | entier, décroissant |
| Chamonix, Descente libre, Les Bosses du Col | `chamonix.free_bosses` | entier, décroissant |
| Chamonix, Descente libre, Boulevard de Planpraz | `chamonix.free_parsa` | entier, décroissant |
| Chamonix, Avalanche, La Grande Verticale | `chamonix.avalanche_nants` | entier, décroissant |
| Chamonix, Avalanche, Combe de Charlanon | `chamonix.avalanche_charlanon` | entier, décroissant |
| Zermatt, Géant des Mélèzes | `zermatt.gs1` | temps, au centième, croissant |
| Zermatt, Slalom du Stade | `zermatt.sl1` | temps, au centième, croissant |
| Zermatt, Descente du Cervin | `zermatt.dh1` | temps, au centième, croissant |
| Zermatt, Snowpark du Soleil | `zermatt.park1` | entier, décroissant |
| Zermatt, Descente libre, La Haute Route | `zermatt.free_national` | entier, décroissant |
| Zermatt, Descente libre, Combe des Mélèzes | `zermatt.free_kumme` | entier, décroissant |
| Zermatt, Descente libre, Le Stade | `zermatt.free_stade` | entier, décroissant |
| Zermatt, Descente libre, Face du Rothorn | `zermatt.free_rothorn` | entier, décroissant |
| Zermatt, Descente libre, Promenade du Soleil | `zermatt.free_soleil` | entier, décroissant |
| Zermatt, Avalanche, La Haute Route | `zermatt.avalanche_national` | entier, décroissant |
| Zermatt, Avalanche, Combe des Mélèzes | `zermatt.avalanche_kumme` | entier, décroissant |
| Kitzbühel, Géant du Gansberg | `kitzbuhel.gs1` | temps, au centième, croissant |
| Kitzbühel, Slalom du Gansberg | `kitzbuhel.sl1` | temps, au centième, croissant |
| Kitzbühel, Descente de la Crête | `kitzbuhel.dh1` | temps, au centième, croissant |
| Kitzbühel, Snowpark de l’Adret | `kitzbuhel.park1` | entier, décroissant |
| Kitzbühel, Descente libre, La Crête du Coq | `kitzbuhel.free_crete` | entier, décroissant |
| Kitzbühel, Descente libre, Le Mur du Gansberg | `kitzbuhel.free_gansberg` | entier, décroissant |
| Kitzbühel, Descente libre, La Sapinière | `kitzbuhel.free_sapins` | entier, décroissant |
| Kitzbühel, Descente libre, Versant du Soleil | `kitzbuhel.free_adret` | entier, décroissant |
| Kitzbühel, Avalanche, La Crête du Coq | `kitzbuhel.avalanche_crete` | entier, décroissant |
| Kitzbühel, Avalanche, Le Mur du Gansberg | `kitzbuhel.avalanche_gansberg` | entier, décroissant |

</details>

## Pour les développeurs

* `Config/App.xcconfig` : identifiant, équipe, version. `Config/Local.xcconfig` (ignoré par git) peut remplacer ces valeurs sur un poste.
* Le dossier `Verticale/` est synchronisé : un nouveau fichier Swift y est compilé sans toucher au projet.
* La page est servie par `Web/AssetSchemeHandler.swift` à l'adresse `verticale://localhost/index.html`. L'hôte `localhost` est volontaire : WebKit considère cette
  origine comme sûre, ce qui rend AudioWorklet et les autres API « secure context » disponibles.
* Dialogue entre le jeu et l'app : documenté en tête de `www/src/core/native.js` ; côté Swift, `Bridge/Bridge.swift`.
* Sauvegarde : chaque `storage.set` est recopié dans `UserDefaults` et remis dans `localStorage` avant le premier script au lancement suivant.
* Si iOS arrête la page faute de mémoire, elle est relancée (trois fois par minute au plus, puis un message propose de réessayer). `native.device.crashes` permet au jeu
  de choisir alors une qualité plus légère.

Arguments de lancement, en Debug seulement (*Edit Scheme > Run > Arguments*) :

| Argument | Effet |
|---|---|
| `-VerticaleQuery "ci=1&autostart=1&q=low"` | paramètres ajoutés à l'adresse de la page ; `ci=1` écrit l'état du jeu chaque seconde sur la sortie standard |
| `-VerticaleOrientation landscape` | force l'orientation (`portrait` ou `landscape`) |
| `-VerticaleRotateAfter 25` | change d'orientation 25 s après que le jeu est prêt |

### Intégration continue

`.github/workflows/verticale-ios.yml` lance `ios/ci/ci.py`, utilisable aussi sur un Mac : `python3 ios/ci/ci.py build`, `play`, `ipa`.
Il compile pour le simulateur, installe et lance le jeu, attend qu'un skieur descende vraiment, prend des captures en paysage, en portrait et du menu, puis compile
une version Release non signée. Les erreurs de compilation, les erreurs JavaScript et les faits importants (prêt ou non, moteur graphique, images par seconde) sont
des annotations du workflow. L'étape « Previews » y ajoute deux captures réduites en base64 ; `ci.py decode` les reconstitue. Pour la retirer, supprimer l'étape.
