import { defineMessages } from "../define";

// What the app says when a change is taken back, or waits a moment so that it can be.
export default defineMessages({
  en: {
    "undo.cancelledNamed": "Cancelled {name}'s reservation",
    "undo.cancelUndone": "Nothing was cancelled",
    "undo.cancelUndoneNamed": "{name}'s reservation is kept",
    "undo.cancelFailedNamed": "{name}'s reservation could not be cancelled. It is still booked.",
    "undo.tablesCleared": "Table assignment removed",
    "undo.createdUndone": "Booking undone. It is cancelled.",
    "undo.editUndone": "Changes undone",
    "undo.failed": "Could not undo.",
    "undo.planUndone": "Seating plan undone",
    "undo.planFailed": "Could not undo the plan: a booking changed since. Open the plan to check it.",
    "undo.tableDeleted": "Deleted table {name}",
    "undo.tableRestored": "Table {name} is back",
    "undo.serviceDeleted": "Deleted the {name} service",
    "undo.serviceRestored": "The {name} service is back",
  },
  es: {
    "undo.cancelledNamed": "Reserva de {name} cancelada",
    "undo.cancelUndone": "No se ha cancelado nada",
    "undo.cancelUndoneNamed": "La reserva de {name} se mantiene",
    "undo.cancelFailedNamed": "No se pudo cancelar la reserva de {name}. Sigue reservada.",
    "undo.tablesCleared": "Asignación de mesa quitada",
    "undo.createdUndone": "Reserva deshecha. Queda cancelada.",
    "undo.editUndone": "Cambios deshechos",
    "undo.failed": "No se pudo deshacer.",
    "undo.planUndone": "Plan de mesas deshecho",
    "undo.planFailed": "No se pudo deshacer el plan: alguna reserva ha cambiado. Abre el plan para revisarlo.",
    "undo.tableDeleted": "Mesa {name} eliminada",
    "undo.tableRestored": "La mesa {name} vuelve a estar",
    "undo.serviceDeleted": "Servicio {name} eliminado",
    "undo.serviceRestored": "El servicio {name} vuelve a estar",
  },
});
