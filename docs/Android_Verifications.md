# Vérifications Android (17 décembre 2026)

**Appareil :** émulateur Android « Medium_Phone » (1080 × 2400). Aucun téléphone physique n'était branché.

**Version testée :** APK de debug construit depuis les sources (`vite build --mode e2e`, `cap sync android`, `gradlew assembleDebug`), branché sur la **base Supabase locale** des parcours (via `adb reverse tcp:54321`), avec un compte de test local. Rien n'a touché Supabase DEV.

**Pilotage :**
- touches et rotation par `adb` (Retour, Entrée, clavier virtuel, `user_rotation`) ;
- contenu de la page lu via le débogage de la WebView, avec Playwright en `connectOverCDP`.

## Résultats

| Point | Résultat |
|---|---|
| Démarrage | OK. À froid sur l'émulateur : écran blanc d'environ 6 s après l'écran de lancement, à revoir sur un vrai téléphone. |
| Navigation et bouton Retour | OK. Retour remonte l'historique (Messages → Services → Garde → Accueil). Depuis l'accueil, il quitte l'application. |
| Retour pendant la saisie d'un formulaire | OK. « Quitter sans enregistrer ? » s'affiche. Un second Retour ferme la confirmation et garde la saisie. |
| Retour sur une feuille (choix de photo) | OK. La feuille se ferme, la page reste. |
| Rotation | OK. La saisie est conservée et aucune page ne déborde en largeur, en portrait comme en paysage. **Corrigé :** en paysage avec le clavier ouvert, le champ en cours de saisie restait caché sous le clavier. |
| Clavier | OK. Il ne masque pas le bouton de connexion, et Entrée valide le formulaire. Voir aussi la correction de rotation. |
| Photos | OK. « Choisir dans la galerie » utilise le sélecteur Android, sans autorisation de stockage. « Prendre une photo » ouvre l'appareil photo du système. Dans les deux cas : « Photo enregistrée » et la photo est remplacée. |
| Autorisations et localisation | La demande n'apparaît qu'au toucher de « Utiliser ma position », et seulement pour la position approximative. Refus : message clair, et la saisie d'une ville est proposée. Accord : sur l'émulateur, la position simulée n'arrive pas au système, donc le message « La position met trop de temps » s'affiche au bout de 15 s. La position elle-même est couverte par le test Playwright `professionnels.spec.ts`. |
| Affichage général | 13 écrans principaux contrôlés en portrait et en paysage : aucun défilement horizontal, aucune erreur affichée. **Corrigé :** le contenu passait sous la barre d'état, et le bandeau « Bêta privée » était caché par l'heure et les icônes. |
| Notifications push | Non testées. Il faut le fichier Firebase de l'application, et ton accord avant tout envoi. |

## Corrections

- **`src/app/keyboard.ts`** (`revealFocusedField`) : clavier ouvert, si le champ en saisie sort de la zone visible (rotation, clavier qui s'agrandit), il est ramené au centre. Test dans `keyboard.test.ts`.
- **`src/design-system/styles/native.css`** : un fond fixe couvre la barre d'état transparente dans l'application.
- **`src/beta/beta.css`** : le bandeau bêta commence sous la barre d'état.

## À vérifier sur un vrai téléphone

- Temps de démarrage à froid.
- Localisation réelle.
- Notifications push, après ton accord.
