// The text of the emails the engine sends (ADR-0024, stage 2). One catalog per locale, for every language the booking
// page speaks. `es` is the source. The others were written by the maintainers and no native speaker has reviewed them
// yet (ADR-0024, amendment of 2026-12-16): to stop sending a language, delete its entry from `EMAIL_CATALOGS` and its
// guests get the restaurant's language, then `es`. Every catalog has the same ids and the same {slots} as `es`. Emails
// to the guest carry no guest name and no typed text (C61).

const es = {
  // Words the reservation card and the party size share.
  "party.one": "1 persona",
  "party.other": "{partySize} personas",
  "row.day": "Día",
  "row.time": "Hora",
  "row.party": "Personas",
  "row.guest": "A nombre de",
  "row.where": "Dónde",
  "row.phone": "Teléfono",
  "map.open": "Cómo llegar",
  "calendar.add": "Añadir al calendario",
  "calendar.attached": "También puedes añadir la reserva a tu calendario con el archivo adjunto.",
  "calendar.updated": "Abre el archivo adjunto para actualizar la reserva en tu calendario.",
  "calendar.removed": "Abre el archivo adjunto para quitar la reserva de tu calendario.",
  // The guest's confirmation, after a change, and after a cancel.
  "confirmation.subject": "Reserva confirmada en {venue}: {dayShort}, {time}",
  "confirmation.subjectNoVenue": "Reserva confirmada: {dayShort}, {time}",
  "confirmation.preheader": "{day} a las {time}, {party}. Te esperamos.",
  "confirmation.heading": "Tu reserva está confirmada",
  "confirmation.lead": "Tienes mesa en {venue} para {party}. Te esperamos.",
  "confirmation.leadNoVenue": "Tienes mesa para {party}. Te esperamos.",
  "confirmation.change": "¿Cambio de planes? Avisa al restaurante cuanto antes, así otras personas podrán reservar tu mesa.",
  // Stays off until ADR-0017 stage 8 passes legal review (REQ-N2). See `GUEST_MANAGE_LINK_ENABLED`.
  "confirmation.manage": "Gestionar mi reserva",
  "confirmation.manageHint": "Desde aquí puedes ver, cambiar o cancelar tu reserva.",
  "modification.subject": "Reserva modificada en {venue}: {dayShort}, {time}",
  "modification.subjectNoVenue": "Reserva modificada: {dayShort}, {time}",
  "modification.preheader": "Así queda tu reserva: {day} a las {time}, {party}.",
  "modification.heading": "Tu reserva ha cambiado",
  "modification.lead": "Hemos actualizado tu reserva en {venue}. Estos son los datos nuevos.",
  "modification.leadNoVenue": "Hemos actualizado tu reserva. Estos son los datos nuevos.",
  "cancellation.subject": "Reserva cancelada en {venue}: {dayShort}, {time}",
  "cancellation.subjectNoVenue": "Reserva cancelada: {dayShort}, {time}",
  "cancellation.preheader": "Cancelada: {day} a las {time}, {party}.",
  "cancellation.heading": "Tu reserva está cancelada",
  "cancellation.lead": "Hemos cancelado tu reserva en {venue}. Estos eran los datos.",
  "cancellation.leadNoVenue": "Hemos cancelado tu reserva. Estos eran los datos.",
  "cancellation.again": "¿Fue un error o prefieres otro día? Ponte en contacto con el restaurante para reservar de nuevo.",
  // The restaurant's notice of a new reservation. It goes to staff, in the restaurant's language, and it alone names
  // the opening hours the reservation falls in (`row.service`), with the word the staff app uses for them.
  "notice.subject": "Nueva reserva: {party}, {dayShort} a las {time}",
  "notice.preheader": "{party}, {day} a las {time}.",
  "notice.heading": "Nueva reserva",
  "notice.lead": "Hay una reserva nueva en {venue}.",
  "notice.leadNoVenue": "Hay una reserva nueva.",
  "notice.where": "La encontrarás en la agenda de OpenCovers.",
  "row.service": "Horario",
  // The calendar entry. The two file names take lower-case ASCII letters and hyphens only.
  "ics.summary": "Reserva en {venue}",
  "ics.summaryNoVenue": "Reserva",
  "ics.cancelled": "Cancelada: {summary}",
  "ics.description": "Reserva para {party}.",
  "ics.alarm": "Tu reserva es en 2 horas, a las {time}.",
  "ics.file": "reserva.ics",
  "ics.fileCancelled": "reserva-cancelada.ics",
  // The self-service link (ADR-0017).
  "link.subject": "Nuevo enlace para tu reserva en {venue}",
  "link.subjectNoVenue": "Nuevo enlace para tu reserva",
  "link.preheader": "Un enlace nuevo para ver, cambiar o cancelar tu reserva.",
  "link.heading": "Nuevo enlace para tu reserva",
  "link.intro": "Aquí tienes un enlace nuevo para ver, cambiar o cancelar tu reserva.",
  "link.intro.many": "Aquí tienes un enlace nuevo para cada una de tus reservas.",
  "link.outro": "Los enlaces anteriores ya no funcionan. Si no lo has pedido tú, puedes ignorar este mensaje.",
  "link.button": "Gestionar mi reserva",
  // The public waitlist join (ADR-0021, section 3, C70). PROVISIONAL text, pending the legal review of the consent
  // and email wording (ADR-0021, Q11), like the placeholder templates above: replace it once the owner confirms it.
  // It holds the venue, the date, the window, the party and the leave link, and never the guest's name.
  "waitlist.subject": "Estás en la lista de espera de {venue}: {dayShort}",
  "waitlist.subjectNoVenue": "Estás en la lista de espera: {dayShort}",
  "waitlist.preheader": "{day}, {party}. Aún no tienes mesa.",
  "waitlist.heading": "Estás en la lista de espera",
  "waitlist.lead": "Te hemos apuntado en la lista de espera de {venue}. Esto no es una reserva. El restaurante te escribirá o te llamará si queda una mesa libre.",
  "waitlist.leadNoVenue": "Te hemos apuntado en la lista de espera. Esto no es una reserva. El restaurante te escribirá o te llamará si queda una mesa libre.",
  "waitlist.leaveHint": "Si ya no puedes venir, sal de la lista con este enlace.",
  "waitlist.leave": "Salir de la lista de espera",
  "waitlist.outro": "Solo te escribimos sobre esta solicitud. Si no la has hecho tú, puedes ignorar este mensaje.",
  "row.window": "Horas",
  "footer.whyWaitlist": "Recibes este mensaje porque te has apuntado en la lista de espera de {venue}.",
  "footer.whyWaitlistNoVenue": "Recibes este mensaje porque te has apuntado en una lista de espera.",
  "footer": "Reservas con OpenCovers",
  "footer.why": "Recibes este mensaje porque has hecho una reserva en {venue}.",
  "footer.whyNoVenue": "Recibes este mensaje porque has hecho una reserva.",
  "footer.notice": "Aviso automático de las reservas de {venue}.",
} as const;

export type EmailMessageId = keyof typeof es;
type EmailCatalog = Readonly<Record<EmailMessageId, string>>;

// The catalogs below keep the order of `es`. English follows the staff app's words: reservation, restaurant, guests.
const en: EmailCatalog = {
  "party.one": "1 guest",
  "party.other": "{partySize} guests",
  "row.day": "Day",
  "row.time": "Time",
  "row.party": "Guests",
  "row.guest": "Name",
  "row.where": "Where",
  "row.phone": "Phone",
  "map.open": "Get directions",
  "calendar.add": "Add to calendar",
  "calendar.attached": "You can also add the reservation to your calendar with the attached file.",
  "calendar.updated": "Open the attached file to update the reservation in your calendar.",
  "calendar.removed": "Open the attached file to remove the reservation from your calendar.",
  "confirmation.subject": "Reservation confirmed at {venue}: {dayShort}, {time}",
  "confirmation.subjectNoVenue": "Reservation confirmed: {dayShort}, {time}",
  "confirmation.preheader": "{day} at {time}, {party}. See you then.",
  "confirmation.heading": "Your reservation is confirmed",
  "confirmation.lead": "You have a table at {venue} for {party}. See you then.",
  "confirmation.leadNoVenue": "You have a table for {party}. See you then.",
  "confirmation.change": "Change of plans? Tell the restaurant as soon as you can, so someone else can book your table.",
  "confirmation.manage": "Manage my reservation",
  "confirmation.manageHint": "You can view, change or cancel your reservation here.",
  "modification.subject": "Reservation changed at {venue}: {dayShort}, {time}",
  "modification.subjectNoVenue": "Reservation changed: {dayShort}, {time}",
  "modification.preheader": "Your reservation now: {day} at {time}, {party}.",
  "modification.heading": "Your reservation has changed",
  "modification.lead": "We've updated your reservation at {venue}. Here are the new details.",
  "modification.leadNoVenue": "We've updated your reservation. Here are the new details.",
  "cancellation.subject": "Reservation cancelled at {venue}: {dayShort}, {time}",
  "cancellation.subjectNoVenue": "Reservation cancelled: {dayShort}, {time}",
  "cancellation.preheader": "Cancelled: {day} at {time}, {party}.",
  "cancellation.heading": "Your reservation is cancelled",
  "cancellation.lead": "We've cancelled your reservation at {venue}. These were the details.",
  "cancellation.leadNoVenue": "We've cancelled your reservation. These were the details.",
  "cancellation.again": "Was it a mistake, or would another day suit you better? Contact the restaurant to book again.",
  "notice.subject": "New reservation: {party}, {dayShort} at {time}",
  "notice.preheader": "{party}, {day} at {time}.",
  "notice.heading": "New reservation",
  "notice.lead": "There's a new reservation at {venue}.",
  "notice.leadNoVenue": "There's a new reservation.",
  "notice.where": "You'll find it in the OpenCovers agenda.",
  "row.service": "Hours",
  "ics.summary": "Reservation at {venue}",
  "ics.summaryNoVenue": "Reservation",
  "ics.cancelled": "Cancelled: {summary}",
  "ics.description": "Reservation for {party}.",
  "ics.alarm": "Your reservation is in 2 hours, at {time}.",
  "ics.file": "reservation.ics",
  "ics.fileCancelled": "reservation-cancelled.ics",
  "link.subject": "New link for your reservation at {venue}",
  "link.subjectNoVenue": "New link for your reservation",
  "link.preheader": "A new link to view, change or cancel your reservation.",
  "link.heading": "New link for your reservation",
  "link.intro": "Here's a new link to view, change or cancel your reservation.",
  "link.intro.many": "Here's a new link for each of your reservations.",
  "link.outro": "Earlier links no longer work. If you didn't ask for this, you can ignore this email.",
  "link.button": "Manage my reservation",
  "waitlist.subject": "You're on the waitlist at {venue}: {dayShort}",
  "waitlist.subjectNoVenue": "You're on the waitlist: {dayShort}",
  "waitlist.preheader": "{day}, {party}. You don't have a table yet.",
  "waitlist.heading": "You're on the waitlist",
  "waitlist.lead": "We've added you to the waitlist at {venue}. This isn't a reservation. The restaurant will write or call you if a table becomes free.",
  "waitlist.leadNoVenue": "We've added you to the waitlist. This isn't a reservation. The restaurant will write or call you if a table becomes free.",
  "waitlist.leaveHint": "If you can no longer come, leave the waitlist with this link.",
  "waitlist.leave": "Leave the waitlist",
  "waitlist.outro": "We only write to you about this request. If you didn't make it, you can ignore this email.",
  "row.window": "Times",
  "footer.whyWaitlist": "You're getting this email because you joined the waitlist at {venue}.",
  "footer.whyWaitlistNoVenue": "You're getting this email because you joined a waitlist.",
  "footer": "Reservations with OpenCovers",
  "footer.why": "You're getting this email because you made a reservation at {venue}.",
  "footer.whyNoVenue": "You're getting this email because you made a reservation.",
  "footer.notice": "Automatic notice of reservations at {venue}.",
};

// Catalan, informal (tu), like the booking page.
const ca: EmailCatalog = {
  "party.one": "1 persona",
  "party.other": "{partySize} persones",
  "row.day": "Dia",
  "row.time": "Hora",
  "row.party": "Persones",
  "row.guest": "A nom de",
  "row.where": "On",
  "row.phone": "Telèfon",
  "map.open": "Com arribar-hi",
  "calendar.add": "Afegir al calendari",
  "calendar.attached": "També pots afegir la reserva al teu calendari amb el fitxer adjunt.",
  "calendar.updated": "Obre el fitxer adjunt per actualitzar la reserva al teu calendari.",
  "calendar.removed": "Obre el fitxer adjunt per treure la reserva del teu calendari.",
  "confirmation.subject": "Reserva confirmada a {venue}: {dayShort}, {time}",
  "confirmation.subjectNoVenue": "Reserva confirmada: {dayShort}, {time}",
  "confirmation.preheader": "{day}, a les {time}, {party}. T'hi esperem.",
  "confirmation.heading": "La teva reserva està confirmada",
  "confirmation.lead": "Tens taula a {venue} per a {party}. T'hi esperem.",
  "confirmation.leadNoVenue": "Tens taula per a {party}. T'hi esperem.",
  "confirmation.change": "Canvi de plans? Avisa el restaurant com més aviat millor, així altres persones podran reservar la teva taula.",
  "confirmation.manage": "Gestionar la meva reserva",
  "confirmation.manageHint": "Des d'aquí pots veure, canviar o cancel·lar la teva reserva.",
  "modification.subject": "Reserva modificada a {venue}: {dayShort}, {time}",
  "modification.subjectNoVenue": "Reserva modificada: {dayShort}, {time}",
  "modification.preheader": "Així queda la teva reserva: {day}, a les {time}, {party}.",
  "modification.heading": "La teva reserva ha canviat",
  "modification.lead": "Hem actualitzat la teva reserva a {venue}. Aquestes són les dades noves.",
  "modification.leadNoVenue": "Hem actualitzat la teva reserva. Aquestes són les dades noves.",
  "cancellation.subject": "Reserva cancel·lada a {venue}: {dayShort}, {time}",
  "cancellation.subjectNoVenue": "Reserva cancel·lada: {dayShort}, {time}",
  "cancellation.preheader": "Cancel·lada: {day}, a les {time}, {party}.",
  "cancellation.heading": "La teva reserva està cancel·lada",
  "cancellation.lead": "Hem cancel·lat la teva reserva a {venue}. Aquestes eren les dades.",
  "cancellation.leadNoVenue": "Hem cancel·lat la teva reserva. Aquestes eren les dades.",
  "cancellation.again": "Ha estat un error o prefereixes un altre dia? Posa't en contacte amb el restaurant per tornar a reservar.",
  "notice.subject": "Nova reserva: {party}, {dayShort} a les {time}",
  "notice.preheader": "{party}, {day}, a les {time}.",
  "notice.heading": "Nova reserva",
  "notice.lead": "Hi ha una reserva nova a {venue}.",
  "notice.leadNoVenue": "Hi ha una reserva nova.",
  "notice.where": "La trobaràs a l'agenda d'OpenCovers.",
  "row.service": "Horari",
  "ics.summary": "Reserva a {venue}",
  "ics.summaryNoVenue": "Reserva",
  "ics.cancelled": "Cancel·lada: {summary}",
  "ics.description": "Reserva per a {party}.",
  "ics.alarm": "La teva reserva és d'aquí a 2 hores, a les {time}.",
  "ics.file": "reserva.ics",
  "ics.fileCancelled": "reserva-cancellada.ics",
  "link.subject": "Enllaç nou per a la teva reserva a {venue}",
  "link.subjectNoVenue": "Enllaç nou per a la teva reserva",
  "link.preheader": "Un enllaç nou per veure, canviar o cancel·lar la teva reserva.",
  "link.heading": "Enllaç nou per a la teva reserva",
  "link.intro": "Aquí tens un enllaç nou per veure, canviar o cancel·lar la teva reserva.",
  "link.intro.many": "Aquí tens un enllaç nou per a cadascuna de les teves reserves.",
  "link.outro": "Els enllaços anteriors ja no funcionen. Si no l'has demanat tu, pots ignorar aquest missatge.",
  "link.button": "Gestionar la meva reserva",
  "waitlist.subject": "Ets a la llista d'espera de {venue}: {dayShort}",
  "waitlist.subjectNoVenue": "Ets a la llista d'espera: {dayShort}",
  "waitlist.preheader": "{day}, {party}. Encara no tens taula.",
  "waitlist.heading": "Ets a la llista d'espera",
  "waitlist.lead": "T'hem apuntat a la llista d'espera de {venue}. Això no és una reserva. El restaurant t'escriurà o et trucarà si queda una taula lliure.",
  "waitlist.leadNoVenue": "T'hem apuntat a la llista d'espera. Això no és una reserva. El restaurant t'escriurà o et trucarà si queda una taula lliure.",
  "waitlist.leaveHint": "Si ja no pots venir, surt de la llista amb aquest enllaç.",
  "waitlist.leave": "Sortir de la llista d'espera",
  "waitlist.outro": "Només t'escrivim sobre aquesta sol·licitud. Si no l'has fet tu, pots ignorar aquest missatge.",
  "row.window": "Hores",
  "footer.whyWaitlist": "Reps aquest missatge perquè t'has apuntat a la llista d'espera de {venue}.",
  "footer.whyWaitlistNoVenue": "Reps aquest missatge perquè t'has apuntat a una llista d'espera.",
  "footer": "Reserves amb OpenCovers",
  "footer.why": "Reps aquest missatge perquè has fet una reserva a {venue}.",
  "footer.whyNoVenue": "Reps aquest missatge perquè has fet una reserva.",
  "footer.notice": "Avís automàtic de les reserves de {venue}.",
};

// French, formal (vous), like the booking page. A plain space stands before a colon and a question mark.
const fr: EmailCatalog = {
  "party.one": "1 personne",
  "party.other": "{partySize} personnes",
  "row.day": "Jour",
  "row.time": "Heure",
  "row.party": "Personnes",
  "row.guest": "Au nom de",
  "row.where": "Adresse",
  "row.phone": "Téléphone",
  "map.open": "Voir l'itinéraire",
  "calendar.add": "Ajouter au calendrier",
  "calendar.attached": "Vous pouvez aussi ajouter la réservation à votre calendrier avec le fichier joint.",
  "calendar.updated": "Ouvrez le fichier joint pour mettre à jour la réservation dans votre calendrier.",
  "calendar.removed": "Ouvrez le fichier joint pour retirer la réservation de votre calendrier.",
  "confirmation.subject": "Réservation confirmée chez {venue} : {dayShort}, {time}",
  "confirmation.subjectNoVenue": "Réservation confirmée : {dayShort}, {time}",
  "confirmation.preheader": "{day} à {time}, {party}. À bientôt.",
  "confirmation.heading": "Votre réservation est confirmée",
  "confirmation.lead": "Votre table chez {venue} est réservée pour {party}. À bientôt.",
  "confirmation.leadNoVenue": "Votre table est réservée pour {party}. À bientôt.",
  "confirmation.change": "Un changement de programme ? Prévenez le restaurant dès que possible, pour que d'autres personnes puissent réserver votre table.",
  "confirmation.manage": "Gérer ma réservation",
  "confirmation.manageHint": "Vous pouvez consulter, modifier ou annuler votre réservation ici.",
  "modification.subject": "Réservation modifiée chez {venue} : {dayShort}, {time}",
  "modification.subjectNoVenue": "Réservation modifiée : {dayShort}, {time}",
  "modification.preheader": "Votre réservation mise à jour : {day} à {time}, {party}.",
  "modification.heading": "Votre réservation a changé",
  "modification.lead": "Nous avons mis à jour votre réservation chez {venue}. Voici les nouvelles informations.",
  "modification.leadNoVenue": "Nous avons mis à jour votre réservation. Voici les nouvelles informations.",
  "cancellation.subject": "Réservation annulée chez {venue} : {dayShort}, {time}",
  "cancellation.subjectNoVenue": "Réservation annulée : {dayShort}, {time}",
  "cancellation.preheader": "Annulée : {day} à {time}, {party}.",
  "cancellation.heading": "Votre réservation est annulée",
  "cancellation.lead": "Nous avons annulé votre réservation chez {venue}. Voici ce qui était prévu.",
  "cancellation.leadNoVenue": "Nous avons annulé votre réservation. Voici ce qui était prévu.",
  "cancellation.again": "Une erreur, ou vous préférez un autre jour ? Contactez le restaurant pour réserver à nouveau.",
  "notice.subject": "Nouvelle réservation : {party}, {dayShort} à {time}",
  "notice.preheader": "{party}, {day} à {time}.",
  "notice.heading": "Nouvelle réservation",
  "notice.lead": "Il y a une nouvelle réservation chez {venue}.",
  "notice.leadNoVenue": "Il y a une nouvelle réservation.",
  "notice.where": "Elle se trouve dans l'agenda d'OpenCovers.",
  "row.service": "Service",
  "ics.summary": "Réservation chez {venue}",
  "ics.summaryNoVenue": "Réservation",
  "ics.cancelled": "Annulée : {summary}",
  "ics.description": "Réservation pour {party}.",
  "ics.alarm": "Votre réservation est dans 2 heures, à {time}.",
  "ics.file": "reservation.ics",
  "ics.fileCancelled": "reservation-annulee.ics",
  "link.subject": "Nouveau lien pour votre réservation chez {venue}",
  "link.subjectNoVenue": "Nouveau lien pour votre réservation",
  "link.preheader": "Un nouveau lien pour consulter, modifier ou annuler votre réservation.",
  "link.heading": "Nouveau lien pour votre réservation",
  "link.intro": "Voici un nouveau lien pour consulter, modifier ou annuler votre réservation.",
  "link.intro.many": "Voici un nouveau lien pour chacune de vos réservations.",
  "link.outro": "Les liens précédents ne fonctionnent plus. Si cette demande ne vient pas de vous, vous pouvez ignorer ce message.",
  "link.button": "Gérer ma réservation",
  "waitlist.subject": "Sur liste d'attente chez {venue} : {dayShort}",
  "waitlist.subjectNoVenue": "Sur liste d'attente : {dayShort}",
  "waitlist.preheader": "{day}, {party}. Vous n'avez pas encore de table.",
  "waitlist.heading": "Vous êtes sur la liste d'attente",
  "waitlist.lead": "Vous êtes bien sur la liste d'attente de {venue}. Ce n'est pas une réservation. Le restaurant vous écrira ou vous appellera si une table se libère.",
  "waitlist.leadNoVenue": "Vous êtes bien sur la liste d'attente. Ce n'est pas une réservation. Le restaurant vous écrira ou vous appellera si une table se libère.",
  "waitlist.leaveHint": "Si vous ne pouvez plus venir, quittez la liste avec ce lien.",
  "waitlist.leave": "Quitter la liste d'attente",
  "waitlist.outro": "Nous vous écrivons uniquement au sujet de cette demande. Si elle ne vient pas de vous, vous pouvez ignorer ce message.",
  "row.window": "Horaires",
  "footer.whyWaitlist": "Vous recevez ce message parce que vous avez rejoint la liste d'attente de {venue}.",
  "footer.whyWaitlistNoVenue": "Vous recevez ce message parce que vous avez rejoint une liste d'attente.",
  "footer": "Réservations avec OpenCovers",
  "footer.why": "Vous recevez ce message parce que vous avez réservé chez {venue}.",
  "footer.whyNoVenue": "Vous recevez ce message parce que vous avez fait une réservation.",
  "footer.notice": "Avis automatique des réservations de {venue}.",
};

// German, informal (du), like the booking page.
const de: EmailCatalog = {
  "party.one": "1 Person",
  "party.other": "{partySize} Personen",
  "row.day": "Tag",
  "row.time": "Uhrzeit",
  "row.party": "Personen",
  "row.guest": "Auf den Namen",
  "row.where": "Adresse",
  "row.phone": "Telefon",
  "map.open": "Route anzeigen",
  "calendar.add": "Zum Kalender hinzufügen",
  "calendar.attached": "Mit der angehängten Datei kannst du die Reservierung auch in deinen Kalender eintragen.",
  "calendar.updated": "Öffne die angehängte Datei, um die Reservierung in deinem Kalender zu aktualisieren.",
  "calendar.removed": "Öffne die angehängte Datei, um die Reservierung aus deinem Kalender zu entfernen.",
  "confirmation.subject": "Reservierung bestätigt bei {venue}: {dayShort}, {time}",
  "confirmation.subjectNoVenue": "Reservierung bestätigt: {dayShort}, {time}",
  "confirmation.preheader": "{day} um {time} Uhr, {party}. Wir freuen uns auf deinen Besuch.",
  "confirmation.heading": "Deine Reservierung ist bestätigt",
  "confirmation.lead": "Dein Tisch bei {venue} ist für {party} reserviert. Wir freuen uns auf deinen Besuch.",
  "confirmation.leadNoVenue": "Dein Tisch ist für {party} reserviert. Wir freuen uns auf deinen Besuch.",
  "confirmation.change": "Kommt etwas dazwischen? Sag dem Restaurant möglichst früh Bescheid, damit andere deinen Tisch reservieren können.",
  "confirmation.manage": "Meine Reservierung verwalten",
  "confirmation.manageHint": "Hier kannst du deine Reservierung ansehen, ändern oder stornieren.",
  "modification.subject": "Reservierung geändert bei {venue}: {dayShort}, {time}",
  "modification.subjectNoVenue": "Reservierung geändert: {dayShort}, {time}",
  "modification.preheader": "Deine Reservierung jetzt: {day} um {time} Uhr, {party}.",
  "modification.heading": "Deine Reservierung wurde geändert",
  "modification.lead": "Wir haben deine Reservierung bei {venue} aktualisiert. Hier sind die neuen Angaben.",
  "modification.leadNoVenue": "Wir haben deine Reservierung aktualisiert. Hier sind die neuen Angaben.",
  "cancellation.subject": "Reservierung storniert bei {venue}: {dayShort}, {time}",
  "cancellation.subjectNoVenue": "Reservierung storniert: {dayShort}, {time}",
  "cancellation.preheader": "Storniert: {day} um {time} Uhr, {party}.",
  "cancellation.heading": "Deine Reservierung ist storniert",
  "cancellation.lead": "Wir haben deine Reservierung bei {venue} storniert. Das waren die Angaben.",
  "cancellation.leadNoVenue": "Wir haben deine Reservierung storniert. Das waren die Angaben.",
  "cancellation.again": "War das ein Versehen, oder passt dir ein anderer Tag besser? Melde dich beim Restaurant, um neu zu reservieren.",
  "notice.subject": "Neue Reservierung: {party}, {dayShort}, {time} Uhr",
  "notice.preheader": "{party}, {day} um {time} Uhr.",
  "notice.heading": "Neue Reservierung",
  "notice.lead": "Es gibt eine neue Reservierung bei {venue}.",
  "notice.leadNoVenue": "Es gibt eine neue Reservierung.",
  "notice.where": "Sie steht in der Agenda von OpenCovers.",
  "row.service": "Öffnungszeit",
  "ics.summary": "Reservierung bei {venue}",
  "ics.summaryNoVenue": "Reservierung",
  "ics.cancelled": "Storniert: {summary}",
  "ics.description": "Reservierung für {party}.",
  "ics.alarm": "Deine Reservierung ist in 2 Stunden, um {time} Uhr.",
  "ics.file": "reservierung.ics",
  "ics.fileCancelled": "reservierung-storniert.ics",
  "link.subject": "Neuer Link für deine Reservierung bei {venue}",
  "link.subjectNoVenue": "Neuer Link für deine Reservierung",
  "link.preheader": "Ein neuer Link zum Ansehen, Ändern oder Stornieren deiner Reservierung.",
  "link.heading": "Neuer Link für deine Reservierung",
  "link.intro": "Hier ist ein neuer Link, mit dem du deine Reservierung ansehen, ändern oder stornieren kannst.",
  "link.intro.many": "Hier ist ein neuer Link für jede deiner Reservierungen.",
  "link.outro": "Frühere Links funktionieren nicht mehr. Wenn du das nicht angefordert hast, kannst du diese Nachricht ignorieren.",
  "link.button": "Meine Reservierung verwalten",
  "waitlist.subject": "Auf der Warteliste bei {venue}: {dayShort}",
  "waitlist.subjectNoVenue": "Auf der Warteliste: {dayShort}",
  "waitlist.preheader": "{day}, {party}. Du hast noch keinen Tisch.",
  "waitlist.heading": "Du stehst auf der Warteliste",
  "waitlist.lead": "Du stehst jetzt auf der Warteliste von {venue}. Das ist keine Reservierung. Das Restaurant schreibt dir oder ruft dich an, wenn ein Tisch frei wird.",
  "waitlist.leadNoVenue": "Du stehst jetzt auf der Warteliste. Das ist keine Reservierung. Das Restaurant schreibt dir oder ruft dich an, wenn ein Tisch frei wird.",
  "waitlist.leaveHint": "Wenn du doch nicht kommen kannst, verlasse die Warteliste über diesen Link.",
  "waitlist.leave": "Warteliste verlassen",
  "waitlist.outro": "Wir schreiben dir nur wegen dieser Anfrage. Wenn sie nicht von dir stammt, kannst du diese Nachricht ignorieren.",
  "row.window": "Zeitraum",
  "footer.whyWaitlist": "Du erhältst diese Nachricht, weil du dich bei {venue} auf die Warteliste gesetzt hast.",
  "footer.whyWaitlistNoVenue": "Du erhältst diese Nachricht, weil du dich auf eine Warteliste gesetzt hast.",
  "footer": "Reservierungen mit OpenCovers",
  "footer.why": "Du erhältst diese Nachricht, weil du bei {venue} reserviert hast.",
  "footer.whyNoVenue": "Du erhältst diese Nachricht, weil du reserviert hast.",
  "footer.notice": "Automatische Benachrichtigung über Reservierungen bei {venue}.",
};

// Italian, informal (tu), like the booking page. The subjects put the state after the name: "annullata da {venue}"
// would read as cancelled by the restaurant.
const it: EmailCatalog = {
  "party.one": "1 persona",
  "party.other": "{partySize} persone",
  "row.day": "Giorno",
  "row.time": "Ora",
  "row.party": "Persone",
  "row.guest": "A nome di",
  "row.where": "Dove",
  "row.phone": "Telefono",
  "map.open": "Come arrivare",
  "calendar.add": "Aggiungi al calendario",
  "calendar.attached": "Puoi anche aggiungere la prenotazione al tuo calendario con il file allegato.",
  "calendar.updated": "Apri il file allegato per aggiornare la prenotazione nel tuo calendario.",
  "calendar.removed": "Apri il file allegato per togliere la prenotazione dal tuo calendario.",
  "confirmation.subject": "Prenotazione da {venue} confermata: {dayShort}, {time}",
  "confirmation.subjectNoVenue": "Prenotazione confermata: {dayShort}, {time}",
  "confirmation.preheader": "{day} alle {time}, {party}. Ti aspettiamo.",
  "confirmation.heading": "La tua prenotazione è confermata",
  "confirmation.lead": "Hai un tavolo da {venue} per {party}. Ti aspettiamo.",
  "confirmation.leadNoVenue": "Hai un tavolo per {party}. Ti aspettiamo.",
  "confirmation.change": "Cambio di programma? Avvisa il ristorante il prima possibile, così altre persone potranno prenotare il tuo tavolo.",
  "confirmation.manage": "Gestisci la mia prenotazione",
  "confirmation.manageHint": "Da qui puoi vedere, modificare o annullare la tua prenotazione.",
  "modification.subject": "Prenotazione da {venue} modificata: {dayShort}, {time}",
  "modification.subjectNoVenue": "Prenotazione modificata: {dayShort}, {time}",
  "modification.preheader": "La tua prenotazione adesso: {day} alle {time}, {party}.",
  "modification.heading": "La tua prenotazione è cambiata",
  "modification.lead": "Abbiamo aggiornato la tua prenotazione da {venue}. Ecco i nuovi dati.",
  "modification.leadNoVenue": "Abbiamo aggiornato la tua prenotazione. Ecco i nuovi dati.",
  "cancellation.subject": "Prenotazione da {venue} annullata: {dayShort}, {time}",
  "cancellation.subjectNoVenue": "Prenotazione annullata: {dayShort}, {time}",
  "cancellation.preheader": "Annullata: {day} alle {time}, {party}.",
  "cancellation.heading": "La tua prenotazione è annullata",
  "cancellation.lead": "Abbiamo annullato la tua prenotazione da {venue}. Questi erano i dati.",
  "cancellation.leadNoVenue": "Abbiamo annullato la tua prenotazione. Questi erano i dati.",
  "cancellation.again": "È stato un errore o preferisci un altro giorno? Contatta il ristorante per prenotare di nuovo.",
  "notice.subject": "Nuova prenotazione: {party}, {dayShort} alle {time}",
  "notice.preheader": "{party}, {day} alle {time}.",
  "notice.heading": "Nuova prenotazione",
  "notice.lead": "C'è una nuova prenotazione da {venue}.",
  "notice.leadNoVenue": "C'è una nuova prenotazione.",
  "notice.where": "La trovi nell'agenda di OpenCovers.",
  "row.service": "Servizio",
  "ics.summary": "Prenotazione da {venue}",
  "ics.summaryNoVenue": "Prenotazione",
  "ics.cancelled": "Annullata: {summary}",
  "ics.description": "Prenotazione per {party}.",
  "ics.alarm": "La tua prenotazione è tra 2 ore, alle {time}.",
  "ics.file": "prenotazione.ics",
  "ics.fileCancelled": "prenotazione-annullata.ics",
  "link.subject": "Nuovo link per la tua prenotazione da {venue}",
  "link.subjectNoVenue": "Nuovo link per la tua prenotazione",
  "link.preheader": "Un nuovo link per vedere, modificare o annullare la tua prenotazione.",
  "link.heading": "Nuovo link per la tua prenotazione",
  "link.intro": "Ecco un nuovo link per vedere, modificare o annullare la tua prenotazione.",
  "link.intro.many": "Ecco un nuovo link per ciascuna delle tue prenotazioni.",
  "link.outro": "I link precedenti non funzionano più. Se non l'hai chiesto tu, puoi ignorare questo messaggio.",
  "link.button": "Gestisci la mia prenotazione",
  "waitlist.subject": "Sei in lista d'attesa da {venue}: {dayShort}",
  "waitlist.subjectNoVenue": "Sei in lista d'attesa: {dayShort}",
  "waitlist.preheader": "{day}, {party}. Non hai ancora un tavolo.",
  "waitlist.heading": "Sei in lista d'attesa",
  "waitlist.lead": "Ora sei nella lista d'attesa di {venue}. Questa non è una prenotazione. Il ristorante ti scriverà o ti chiamerà se si libera un tavolo.",
  "waitlist.leadNoVenue": "Ora sei nella lista d'attesa. Questa non è una prenotazione. Il ristorante ti scriverà o ti chiamerà se si libera un tavolo.",
  "waitlist.leaveHint": "Se non puoi più venire, esci dalla lista con questo link.",
  "waitlist.leave": "Esci dalla lista d'attesa",
  "waitlist.outro": "Ti scriviamo solo per questa richiesta. Se non l'hai fatta tu, puoi ignorare questo messaggio.",
  "row.window": "Orario",
  "footer.whyWaitlist": "Ricevi questo messaggio perché hai chiesto di entrare nella lista d'attesa di {venue}.",
  "footer.whyWaitlistNoVenue": "Ricevi questo messaggio perché hai chiesto di entrare in una lista d'attesa.",
  "footer": "Prenotazioni con OpenCovers",
  "footer.why": "Ricevi questo messaggio perché hai prenotato da {venue}.",
  "footer.whyNoVenue": "Ricevi questo messaggio perché hai fatto una prenotazione.",
  "footer.notice": "Avviso automatico delle prenotazioni di {venue}.",
};

// Portuguese as written in Portugal, formal (third person), like the booking page.
const pt: EmailCatalog = {
  "party.one": "1 pessoa",
  "party.other": "{partySize} pessoas",
  "row.day": "Dia",
  "row.time": "Hora",
  "row.party": "Pessoas",
  "row.guest": "Em nome de",
  "row.where": "Onde",
  "row.phone": "Telefone",
  "map.open": "Como chegar",
  "calendar.add": "Adicionar ao calendário",
  "calendar.attached": "Também pode adicionar a reserva ao seu calendário com o ficheiro em anexo.",
  "calendar.updated": "Abra o ficheiro em anexo para atualizar a reserva no seu calendário.",
  "calendar.removed": "Abra o ficheiro em anexo para retirar a reserva do seu calendário.",
  "confirmation.subject": "Reserva confirmada em {venue}: {dayShort}, {time}",
  "confirmation.subjectNoVenue": "Reserva confirmada: {dayShort}, {time}",
  "confirmation.preheader": "{day}, às {time}, {party}. Esperamos por si.",
  "confirmation.heading": "A sua reserva está confirmada",
  "confirmation.lead": "Tem mesa em {venue} para {party}. Esperamos por si.",
  "confirmation.leadNoVenue": "Tem mesa para {party}. Esperamos por si.",
  "confirmation.change": "Mudança de planos? Avise o restaurante assim que puder, para que outras pessoas possam reservar a sua mesa.",
  "confirmation.manage": "Gerir a minha reserva",
  "confirmation.manageHint": "Aqui pode ver, alterar ou cancelar a sua reserva.",
  "modification.subject": "Reserva alterada em {venue}: {dayShort}, {time}",
  "modification.subjectNoVenue": "Reserva alterada: {dayShort}, {time}",
  "modification.preheader": "A sua reserva fica assim: {day}, às {time}, {party}.",
  "modification.heading": "A sua reserva foi alterada",
  "modification.lead": "Atualizámos a sua reserva em {venue}. Estes são os novos dados.",
  "modification.leadNoVenue": "Atualizámos a sua reserva. Estes são os novos dados.",
  "cancellation.subject": "Reserva cancelada em {venue}: {dayShort}, {time}",
  "cancellation.subjectNoVenue": "Reserva cancelada: {dayShort}, {time}",
  "cancellation.preheader": "Cancelada: {day}, às {time}, {party}.",
  "cancellation.heading": "A sua reserva está cancelada",
  "cancellation.lead": "Cancelámos a sua reserva em {venue}. Estes eram os dados.",
  "cancellation.leadNoVenue": "Cancelámos a sua reserva. Estes eram os dados.",
  "cancellation.again": "Foi um engano ou prefere outro dia? Contacte o restaurante para reservar de novo.",
  "notice.subject": "Nova reserva: {party}, {dayShort} às {time}",
  "notice.preheader": "{party}, {day}, às {time}.",
  "notice.heading": "Nova reserva",
  "notice.lead": "Há uma nova reserva em {venue}.",
  "notice.leadNoVenue": "Há uma nova reserva.",
  "notice.where": "Está na agenda do OpenCovers.",
  "row.service": "Horário",
  "ics.summary": "Reserva em {venue}",
  "ics.summaryNoVenue": "Reserva",
  "ics.cancelled": "Cancelada: {summary}",
  "ics.description": "Reserva para {party}.",
  "ics.alarm": "A sua reserva é daqui a 2 horas, às {time}.",
  "ics.file": "reserva.ics",
  "ics.fileCancelled": "reserva-cancelada.ics",
  "link.subject": "Nova ligação para a sua reserva em {venue}",
  "link.subjectNoVenue": "Nova ligação para a sua reserva",
  "link.preheader": "Uma nova ligação para ver, alterar ou cancelar a sua reserva.",
  "link.heading": "Nova ligação para a sua reserva",
  "link.intro": "Aqui tem uma nova ligação para ver, alterar ou cancelar a sua reserva.",
  "link.intro.many": "Aqui tem uma nova ligação para cada uma das suas reservas.",
  "link.outro": "As ligações anteriores já não funcionam. Se não foi você a pedir, pode ignorar esta mensagem.",
  "link.button": "Gerir a minha reserva",
  "waitlist.subject": "Está na lista de espera de {venue}: {dayShort}",
  "waitlist.subjectNoVenue": "Está na lista de espera: {dayShort}",
  "waitlist.preheader": "{day}, {party}. Ainda não tem mesa.",
  "waitlist.heading": "Está na lista de espera",
  "waitlist.lead": "Já está na lista de espera de {venue}. Isto não é uma reserva. O restaurante vai escrever-lhe ou ligar-lhe se ficar uma mesa livre.",
  "waitlist.leadNoVenue": "Já está na lista de espera. Isto não é uma reserva. O restaurante vai escrever-lhe ou ligar-lhe se ficar uma mesa livre.",
  "waitlist.leaveHint": "Se já não puder vir, saia da lista com esta ligação.",
  "waitlist.leave": "Sair da lista de espera",
  "waitlist.outro": "Só lhe escrevemos sobre este pedido. Se não foi você a fazê-lo, pode ignorar esta mensagem.",
  "row.window": "Horas",
  "footer.whyWaitlist": "Recebe esta mensagem porque pediu para entrar na lista de espera de {venue}.",
  "footer.whyWaitlistNoVenue": "Recebe esta mensagem porque pediu para entrar numa lista de espera.",
  "footer": "Reservas com OpenCovers",
  "footer.why": "Recebe esta mensagem porque fez uma reserva em {venue}.",
  "footer.whyNoVenue": "Recebe esta mensagem porque fez uma reserva.",
  "footer.notice": "Aviso automático das reservas de {venue}.",
};

/**
 * The catalogs emails are written from. A locale without an entry here falls back (see `resolveEmailLocale`), so
 * deleting an entry is how a language is withdrawn.
 */
export const EMAIL_CATALOGS: Readonly<Record<string, EmailCatalog>> = { es, en, ca, fr, de, it, pt };

/** The locale every fallback ends in. */
export const FALLBACK_EMAIL_LOCALE = "es";

function hasCatalog(locale: string | null | undefined): locale is string {
  return typeof locale === "string" && Object.hasOwn(EMAIL_CATALOGS, locale);
}

/**
 * The locale of an email: the guest's stored locale if a catalog ships for it, else the venue's online-booking
 * locale if one does, else `es`. Never throws, whatever the inputs.
 */
export function resolveEmailLocale(stored: string | null | undefined, venue: string | null | undefined): string {
  if (hasCatalog(stored)) return stored;
  if (hasCatalog(venue)) return venue;
  return FALLBACK_EMAIL_LOCALE;
}

/** Fills `{slot}`s from `slots`. A slot with no value is left as written, and a value is never read for slots. */
export function fill(template: string, slots: Readonly<Record<string, string | number>>): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => (Object.hasOwn(slots, name) ? String(slots[name]) : whole));
}

/** The names of the `{slots}` in a template. */
export function slotNames(template: string): string[] {
  return [...new Set([...template.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();
}

/** The message `id` in `locale`, with slots filled. A locale without a catalog reads `es`. */
export function message(locale: string, id: EmailMessageId, slots: Readonly<Record<string, string | number>> = {}): string {
  const catalog = hasCatalog(locale) ? EMAIL_CATALOGS[locale] : EMAIL_CATALOGS[FALLBACK_EMAIL_LOCALE];
  return fill(catalog[id], slots);
}

/**
 * A calendar date (`YYYY-MM-DD`) written for `locale`. Built from the calendar date and formatted in UTC, so no
 * timezone moves the day. Anything that is not a calendar date, or a locale the runtime rejects, comes back as given
 * or formatted in `es`: this never throws.
 */
export function formatEmailDate(date: string, locale: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return date;
  const at = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (at.toISOString().slice(0, 10) !== date) return date;
  for (const tag of [locale, FALLBACK_EMAIL_LOCALE]) {
    try {
      return new Intl.DateTimeFormat(tag, { dateStyle: "full", timeZone: "UTC" }).format(at);
    } catch {
      // try the fallback
    }
  }
  return date;
}

function formatUtc(date: string, locale: string, options: Intl.DateTimeFormatOptions): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  const at = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (at.toISOString().slice(0, 10) !== date) return null;
  for (const tag of [locale, FALLBACK_EMAIL_LOCALE]) {
    try {
      const text = new Intl.DateTimeFormat(tag, { ...options, timeZone: "UTC" }).format(at);
      // Spanish writes "martes 1 de diciembre" and "mar 1 dic", with no comma after the weekday and no full stops.
      // Every other language keeps what its own rules give ("Dienstag, 1. Dezember", "mar. 1 déc.").
      return tag.startsWith("es") ? text.replace(",", "").replace(/\./g, "") : text;
    } catch {
      // try the fallback
    }
  }
  return null;
}

/** `martes 1 de diciembre`, `Tuesday, December 1`: the weekday and day of a calendar date, with no year. */
export function formatEmailDay(date: string, locale: string): string {
  return formatUtc(date, locale, { weekday: "long", day: "numeric", month: "long" }) ?? date;
}

/** `mar 1 dic`, `Tue, Dec 1`: the short form for subject lines. */
export function formatEmailDayShort(date: string, locale: string): string {
  return formatUtc(date, locale, { weekday: "short", day: "numeric", month: "short" }) ?? date;
}

/** `1 persona` or `4 personas`. In all seven languages one is singular and every larger party is plural. */
export function partyLabel(locale: string, partySize: number): string {
  return message(locale, partySize === 1 ? "party.one" : "party.other", { partySize });
}

/**
 * `text` with its first letter in upper case. A line that opens with the day would otherwise start in lower case in
 * the languages that write weekdays so ("martes 1 de diciembre a las 20:30").
 */
export function capitalized(text: string, locale: string): string {
  const [first = "", ...rest] = text;
  try {
    return first.toLocaleUpperCase(locale) + rest.join("");
  } catch {
    return first.toUpperCase() + rest.join("");
  }
}
