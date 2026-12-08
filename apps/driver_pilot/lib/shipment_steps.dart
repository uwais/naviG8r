import "eway_bill_words.dart"
    show TruckMismatchReader, ewayBillTruckMismatchSentence;
import "shipper/shipper_words.dart" show carrierOf;
import "ui/nv_status_label.dart" show NvStatusTone;
import "ui/nv_step_list.dart" show NvStepState;

// The shipper's view of one shipment: the "Shipment step mapping" in spec/screens.md, worked out
// from the booking status, the e-way bill, whether the delivery is accepted and, where the screen
// has it, the trip's status. The shipment screen, the shipments list "Next:" line and the Home
// "Needs you" card all read this.

/// Who acts on the current step.
enum ShipmentActor { shipper, carrier, nobody }

/// Where the shipper's e-way bill stands. There is no stored "yes, it needs one" answer, so
/// no bill at all is [none] (RECON gap 1). NaviG8r does not check a bill before the trip
/// (owner, 22 Oct 2026); [problem] is only for a bill ops happened to look up and flag.
/// [truckOrTimeWrong] is a bill whose truck is not the trip's or whose valid-until time has passed:
/// the trip cannot start on it (eway_bill_start_gate.dart).
enum EwayBillStage {
  none,
  notNeeded,
  billWithoutTruck,
  billWithTruck,
  truckOrTimeWrong,
  problem
}

enum ShipmentStepName { booked, carrierAccepts, ewayBill, onTheWay, delivered }

class ShipmentStep {
  const ShipmentStep(this.name, this.title, this.state, {this.who});
  final ShipmentStepName name;
  final String title;
  final NvStepState state;

  /// Who does the step: "You" or the carrier's name.
  final String? who;
}

class ShipmentProgress {
  const ShipmentProgress({
    required this.steps,
    required this.current,
    required this.actor,
    required this.next,
    required this.task,
    required this.statusWord,
    required this.statusTone,
    required this.ewayBill,
    required this.inTransit,
  });

  /// Empty for a cancelled shipment, which shows no steps.
  final List<ShipmentStep> steps;
  final ShipmentStepName? current;
  final ShipmentActor actor;

  /// The words after "Next:" on a list card, or null when nothing more happens.
  final String? next;

  /// The shipper's own task, such as "Make the e-way bill", or null when someone else acts.
  final String? task;
  final String statusWord;
  final NvStatusTone statusTone;
  final EwayBillStage ewayBill;
  final bool inTransit;

  /// A cancelled shipment is the only one with no steps.
  bool get cancelled => steps.isEmpty;
  bool get delivered => current == ShipmentStepName.delivered;
}

/// The same tests as the start gate: trucks compared in the portal form, and a truck with no
/// valid-until time counts as not added. [now] is the phone's clock, which can be minutes off the
/// server's; the server decides when the carrier taps Start.
EwayBillStage ewayBillStageOf(Map<String, dynamic> shipment, {DateTime? now}) {
  final bill = shipment["ewayBill"];
  if (bill is! Map) return EwayBillStage.none;
  if (bill["kind"] == "NOT_NEEDED") return EwayBillStage.notNeeded;
  if (bill["kind"] != "BILL") return EwayBillStage.none;
  final check = bill["check"];
  // A flagged bill wins over a missing truck: the fix may change the bill the truck goes on (RECON gap 4).
  if (check is Map && check["result"] == "PROBLEM") {
    return EwayBillStage.problem;
  }
  final truck = bill["truckNumber"];
  final validUntil = bill["validUntilUtcMs"];
  if (truck is! String || truck.trim().isEmpty || validUntil is! num) {
    return EwayBillStage.billWithoutTruck;
  }
  final truckDiffers = ewayBillTruckMismatchSentence(
          shipment, Map<String, dynamic>.from(bill),
          reader: TruckMismatchReader.shipper) !=
      null;
  if (truckDiffers ||
      validUntil <= (now ?? DateTime.now()).millisecondsSinceEpoch) {
    return EwayBillStage.truckOrTimeWrong;
  }
  return EwayBillStage.billWithTruck;
}

/// A booking is made before checkout, so a closed or failed checkout leaves it booked and unpaid.
bool paymentNotTaken(String? paymentStatus) =>
    paymentStatus == "CREATED" || paymentStatus == "FAILED";

/// [tripStatus] is the trip's status when the screen loaded the trip; without it a started trip
/// reads as not started yet. [paymentStatus] is the payment's status: the shipment screen reads the
/// payment, and the shipper's shipment list sends it on each card.
ShipmentProgress shipmentProgress(Map<String, dynamic> shipment,
    {String? tripStatus, String? paymentStatus, DateTime? now}) {
  final status = shipment["status"]?.toString() ?? "";
  final carrier = carrierOf(shipment);
  final unpaid = paymentNotTaken(paymentStatus);
  final stage = ewayBillStageOf(shipment, now: now);
  final waitingForCarrier = status == "PENDING_CARRIER_ACCEPT";
  // A trip can name its truck before the carrier accepts (owner, 22 Oct 2026); then accepting is all that is left.
  final truckKnown =
      (shipment["assignedTruckNumber"]?.toString() ?? "").trim().isNotEmpty;
  final delivered = status == "PENDING_RELEASE" || status == "DELIVERED";
  // Delivery confirmed and the payment held: the shipper's acceptance ends the 48-hour hold early.
  // The server's paymentReady turns true when the hold is over, and then accepting changes nothing.
  // It is the rule Finance's release uses, so a wrong phone clock cannot move the task.
  final awaitingAcceptance = status == "PENDING_RELEASE" &&
      shipment["podAtUtcMs"] is num &&
      shipment["podAcceptedAtUtcMs"] == null &&
      shipment["paymentReady"] != true;
  final inTransit = status == "BOOKED" &&
      (tripStatus == "IN_PROGRESS" || tripStatus == "COMPLETED");

  if (status == "FAILED_CARRIER_REFUNDED") {
    return ShipmentProgress(
        steps: const [],
        current: null,
        actor: ShipmentActor.nobody,
        next: null,
        task: null,
        statusWord: "Cancelled",
        statusTone: NvStatusTone.ended,
        ewayBill: stage,
        inTransit: false);
  }

  final (ShipmentStepName current, ShipmentActor actor, String? next) =
      switch (stage) {
    _ when awaitingAcceptance => (
        ShipmentStepName.delivered,
        ShipmentActor.shipper,
        "You accept the delivery"
      ),
    _ when delivered => (
        ShipmentStepName.delivered,
        ShipmentActor.nobody,
        null
      ),
    _ when inTransit => (
        ShipmentStepName.onTheWay,
        ShipmentActor.carrier,
        "$carrier confirms delivery"
      ),
    // The server refuses Accept until the booking is paid, so "accepts" would promise what cannot happen yet.
    _ when waitingForCarrier && unpaid => (
        ShipmentStepName.carrierAccepts,
        ShipmentActor.carrier,
        "$carrier can accept once you pay"
      ),
    // No stored answer to the step-0 question, so the nearest row is "needed / not needed".
    _ when waitingForCarrier || status != "BOOKED" => (
        ShipmentStepName.carrierAccepts,
        ShipmentActor.carrier,
        truckKnown ? "$carrier accepts" : "$carrier accepts and names the truck"
      ),
    EwayBillStage.none => (
        ShipmentStepName.ewayBill,
        ShipmentActor.shipper,
        "You make the e-way bill"
      ),
    // The shipper adds the truck; the carrier only reads the bill (owner decision, 18 Oct 2026).
    EwayBillStage.billWithoutTruck => (
        ShipmentStepName.ewayBill,
        ShipmentActor.shipper,
        "You add the truck to the e-way bill"
      ),
    EwayBillStage.problem => (
        ShipmentStepName.ewayBill,
        ShipmentActor.shipper,
        "You fix the e-way bill"
      ),
    EwayBillStage.truckOrTimeWrong => (
        ShipmentStepName.ewayBill,
        ShipmentActor.shipper,
        "You check the truck and valid-until time on the e-way bill"
      ),
    EwayBillStage.billWithTruck || EwayBillStage.notNeeded => (
        ShipmentStepName.onTheWay,
        ShipmentActor.carrier,
        "$carrier starts the trip"
      ),
  };

  final task = actor == ShipmentActor.shipper
      ? switch (stage) {
          _ when awaitingAcceptance => "Accept delivery",
          EwayBillStage.none => "Make the e-way bill",
          EwayBillStage.billWithoutTruck => "Add the truck to the e-way bill",
          EwayBillStage.problem ||
          EwayBillStage.truckOrTimeWrong =>
            "Fix the e-way bill",
          _ => null,
        }
      : null;

  final (String statusWord, NvStatusTone statusTone) = switch (status) {
    _ when delivered => ("Delivered", NvStatusTone.good),
    _ when unpaid => ("Not paid", NvStatusTone.problem),
    _ when stage == EwayBillStage.problem => (
        "E-way bill needs a fix",
        NvStatusTone.problem
      ),
    _ when inTransit => ("On the way", NvStatusTone.info),
    _ when actor == ShipmentActor.shipper &&
        stage == EwayBillStage.truckOrTimeWrong =>
      ("E-way bill needs a fix", NvStatusTone.problem),
    "PENDING_CARRIER_ACCEPT" => ("Waiting for carrier", NvStatusTone.attention),
    "BOOKED" => ("Accepted", NvStatusTone.info),
    // A status this app does not know yet still reads as a word, never as its code.
    _ => ("Booked", NvStatusTone.info),
  };

  NvStepState stateWhen(bool done, {bool inProgress = false}) => done
      ? NvStepState.done
      : (inProgress ? NvStepState.waiting : NvStepState.later);

  final ewayBillState = switch (stage) {
    _ when delivered => NvStepState.done,
    EwayBillStage.notNeeded || EwayBillStage.billWithTruck => NvStepState.done,
    EwayBillStage.problem => NvStepState.problem,
    // Once the trip is on the way, the start no longer waits on this bill. Before the carrier accepts, the
    // start does not wait on it yet either.
    EwayBillStage.truckOrTimeWrong => inTransit
        ? NvStepState.done
        : (waitingForCarrier ? NvStepState.later : NvStepState.problem),
    EwayBillStage.none ||
    EwayBillStage.billWithoutTruck =>
      waitingForCarrier ? NvStepState.later : NvStepState.yours,
  };

  return ShipmentProgress(
    steps: [
      unpaid
          ? const ShipmentStep(
              ShipmentStepName.booked, "Booked, not paid", NvStepState.problem)
          : const ShipmentStep(
              ShipmentStepName.booked, "Booked and paid", NvStepState.done),
      ShipmentStep(
          ShipmentStepName.carrierAccepts,
          truckKnown ? "Carrier accepts" : "Carrier accepts and names the truck",
          stateWhen(!waitingForCarrier, inProgress: true),
          who: carrier),
      ShipmentStep(
          ShipmentStepName.ewayBill,
          stage == EwayBillStage.notNeeded
              ? "E-way bill: not needed"
              : "E-way bill",
          ewayBillState,
          who: "You"),
      ShipmentStep(
          ShipmentStepName.onTheWay,
          "On the way",
          stateWhen(delivered,
              inProgress: inTransit || current == ShipmentStepName.onTheWay),
          who: carrier),
      ShipmentStep(
          ShipmentStepName.delivered, "Delivered", stateWhen(delivered),
          who: carrier),
    ],
    current: current,
    actor: actor,
    next: next,
    task: task,
    statusWord: statusWord,
    statusTone: statusTone,
    ewayBill: stage,
    inTransit: inTransit,
  );
}

/// The shipper's Home task on a shipment, or null when someone else acts next or this login may
/// not do it.
String? shipperTaskFor(Map<String, dynamic> shipment,
    {required bool canWriteBill,
    required bool canAddTruck,
    required bool canAcceptDelivery,
    String? tripStatus,
    DateTime? now}) {
  final progress = shipmentProgress(shipment, tripStatus: tripStatus, now: now);
  final task = progress.task;
  if (task == "Accept delivery") {
    return canAcceptDelivery ? task : null;
  }
  // A wrong truck or a passed valid-until time may need the bill's details and its truck fixed, so both
  // permissions. With no trip status a started trip reads as not started, so the task is not shown.
  if (task != null && progress.ewayBill == EwayBillStage.truckOrTimeWrong) {
    return canAddTruck && canWriteBill && tripStatus != null ? task : null;
  }
  if (task == "Add the truck to the e-way bill") {
    return canAddTruck ? task : null;
  }
  return canWriteBill ? task : null;
}
