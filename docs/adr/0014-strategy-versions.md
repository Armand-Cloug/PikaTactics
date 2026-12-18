# 0014 — Versions nommées des stratégies

Date : 2026-12-18 · Statut : acceptée · Complète : 0011

## Contexte

La v0.3 demande un versionnement : garder des états nommés d'une stratégie (« avant le scrim »),
les comparer et revenir en arrière. Une stratégie a déjà une révision (`strategies.revision`,
contrôle de concurrence, ADR 0011) et l'éditeur garde un historique d'annulation **local** et
temporaire. Ni l'un ni l'autre ne conserve d'état passé côté serveur.

## Options étudiées

1. **Historique automatique de chaque enregistrement.** Complet, mais volumineux (jusqu'à 512 Kio
   par enregistrement), bruité (un enregistrement par minute de travail) et sans nom utile.
2. **Copie côté client** (le navigateur envoie le document à archiver). Simple, mais une version
   pourrait différer de ce qui est réellement enregistré, et doublerait le contrôle du document.
3. **Versions nommées, copiées côté serveur** à partir du document enregistré, à la demande ;
   restauration transactionnelle avec sauvegarde automatique de l'état courant.

## Décision

Option 3 :

- table `strategy_versions` (`strategy_id`, `number` unique par stratégie, `name`, `title` au
  moment de la copie, `document` JSON, `automatic`, `created_by_id`, `created_at`), supprimée en
  cascade avec la stratégie ; l'auteur supprimé laisse la version (`SET NULL`) ;
- 50 versions au plus par stratégie (409 au-delà : en supprimer) ;
- routes `/api/v1/strategies/:id/versions` : lister (sans documents), créer (`{ name }`), lire,
  restaurer (`{ revision }`), supprimer ;
- droits : consulter = rôles qui peuvent modifier les stratégies de l'équipe (ou propriétaire),
  exposé dans `permissions.versions` ; créer, restaurer, supprimer = droit de modifier **cette**
  stratégie (une stratégie publiée demande le droit de publication). Non-membre : 404 ;
- **restauration** dans une transaction : version automatique de l'état courant, puis
  remplacement du document avec contrôle de révision (409 sans rien conserver si la stratégie a
  changé entre-temps), révision + 1. Les documents sont revalidés (et convertis au format courant)
  à la lecture et à la restauration ;
- audit : `strategy.version.create`, `strategy.version.restore`, `strategy.version.delete`
  (numéros seulement, jamais de contenu) ;
- export des données personnelles : métadonnées des versions des stratégies personnelles
  (numéro, nom, automatique, date) ; les documents restent consultables dans l'application.

## Conséquences

- Une version occupe au plus la taille d'un document (512 Kio) : 50 versions ≈ 25 Mio au pire par
  stratégie, généralement bien moins (quelques Kio par document).
- Restaurer n'efface rien : l'état remplacé devient une version automatique, elle-même
  restaurable. La limite de 50 compte aussi ces sauvegardes.
- L'éditeur recharge le document restauré et repart d'un historique d'annulation vide.
- En v0.4 (collaboration), une restauration devra être diffusée aux autres éditeurs connectés
  comme un remplacement complet du document.
