import { defineMessages } from "../define";

// What the app says when a change is taken back, or waits a moment so that it can be.
export default defineMessages({
  en: {
    "undo.cancelledNamed": "{name}'s reservation cancelled",
    "undo.cancelUndone": "Reservation kept",
    "undo.cancelUndoneNamed": "{name}'s reservation kept",
    "undo.cancelFailedNamed": "Couldn't cancel {name}'s reservation.",
    "undo.tablesCleared": "Table assignment removed",
    "undo.createdUndone": "Reservation cancelled",
    "undo.editUndone": "Changes undone",
    "undo.failed": "Couldn't undo the change.",
    "undo.planUndone": "Seating plan undone",
    "undo.planFailed": "Couldn't undo the seating plan because a reservation changed. Open the plan to check it.",
    "undo.planNotUndone": "Couldn't undo the seating plan. Open the plan to check it.",
    "undo.signedOutUnsaved": {
      one: "You were signed out before your last change was saved. Make it again.",
      other: "You were signed out before your last {count} changes were saved. Make them again.",
    },
    "undo.tableDeleted": "{name} removed",
    "undo.tableRestored": "{name} added back",
    "undo.serviceDeleted": "{name} hours removed",
    "undo.serviceRestored": "{name} hours added back",
  },
  es: {
    "undo.cancelledNamed": "Reserva de {name} cancelada",
    "undo.cancelUndone": "Reserva conservada",
    "undo.cancelUndoneNamed": "Reserva de {name} conservada",
    "undo.cancelFailedNamed": "No se pudo cancelar la reserva de {name}.",
    "undo.tablesCleared": "Asignación de mesa quitada",
    "undo.createdUndone": "Reserva cancelada",
    "undo.editUndone": "Cambios deshechos",
    "undo.failed": "No se pudo deshacer el cambio.",
    "undo.planUndone": "Plan de mesas deshecho",
    "undo.planFailed": "No se pudo deshacer el plan de mesas porque alguna reserva ha cambiado. Abre el plan para revisarlo.",
    "undo.planNotUndone": "No se pudo deshacer el plan de mesas. Abre el plan para revisarlo.",
    "undo.signedOutUnsaved": {
      one: "Se cerró tu sesión antes de guardar tu último cambio. Vuelve a hacerlo.",
      other: "Se cerró tu sesión antes de guardar tus últimos {count} cambios. Vuelve a hacerlos.",
    },
    "undo.tableDeleted": "{name} quitada",
    "undo.tableRestored": "{name} añadida de nuevo",
    "undo.serviceDeleted": "Horario de {name} quitado",
    "undo.serviceRestored": "Horario de {name} añadido de nuevo",
  },
});
