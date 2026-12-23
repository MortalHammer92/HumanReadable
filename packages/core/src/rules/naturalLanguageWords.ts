// Words that clearly belong to one language when they appear in a name. Words shared by French and
// English (total, date, message, image, page, client…) are left out on purpose: they prove nothing.
// So are French words that English names use for something else (modifier, suppression, sans…).

export const FRENCH_WORDS = new Set([
  "achat", "actif", "adresse", "afficher", "ajout", "ajouter", "ancien", "annee", "apres", "attaque",
  "avant", "avec", "bouton", "calcul", "calculer", "carte", "cartes", "charger", "chemin", "chercher",
  "cle", "colonne", "colonnes", "commande", "commandes", "compte", "compteur", "comptes", "connexion",
  "couleur", "courriel", "creer", "dans", "debut", "degats", "dernier", "donnee", "donnees",
  "dossier", "ecran", "ecrire", "enregistrer", "entree", "envoyer", "erreur", "erreurs", "etat",
  "facture", "factures", "faux", "fenetre", "fichier", "fichiers", "filtrer", "gestion", "gestionnaire",
  "heure", "jeu", "joueur", "joueurs", "jour", "les", "lignes", "lire", "liste",
  "mois", "montant", "mot", "mots", "moyenne", "niveau", "nom", "nombre", "nouveau",
  "nouvelle", "obtenir", "panier", "paquet", "partie", "pays", "pioche", "pour", "precedent", "premier",
  "prenom", "prix", "produit", "produits", "quantite", "recuperer", "remise", "reponse", "requete",
  "resultat", "resultats", "sauvegarder", "semaine", "solde", "somme", "sont", "sortie",
  "suivant", "supprimer", "tableau", "taille", "taux", "telephone", "texte", "titre",
  "traitement", "trier", "trouver", "utilisateur", "utilisateurs", "valeur", "valeurs",
  "vente", "ville", "vrai",
]);

export const ENGLISH_WORDS = new Set([
  "account", "add", "address", "amount", "attack", "average", "balance", "button", "card", "cards",
  "cart", "check", "city", "color", "count", "country", "create", "customer", "damage", "delete",
  "find", "first", "from", "game", "get", "has", "invoice", "invoices", "item", "items", "key", "last",
  "level", "line", "lines", "list", "load", "name", "new", "next", "number", "old", "order", "orders",
  "password", "path", "phone", "player", "players", "previous", "price", "purchase", "rate", "read",
  "remove", "request", "response", "result", "results", "sale", "save", "send", "set", "size",
  "start", "sum", "text", "title", "turn", "update", "user", "users", "value", "values", "window",
  "with", "word", "write",
]);
