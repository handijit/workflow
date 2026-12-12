import { definePermissions, mergePermissions } from "@handijitcom/access";

import { WORKFLOW_PERMISSIONS } from "../../lib/index";
import type { WorkflowDefinition } from "../../lib/index";

/** The work order's record type and flow keys. */
const ORDER = "workorder.work_order";
const SHIP = "shipping.shipment";

/** A work order's flow, after the service document's `workorder.transition`. */
const WORK_ORDER: WorkflowDefinition = {
  key: "workorder.workshop",
  subjectType: ORDER,
  label: "Atölye iş emri",
  initial: "open",
  states: [
    { key: "open", label: "Açık", tone: "info" },
    { key: "planned", label: "Planlandı" },
    {
      key: "in_progress",
      label: "İşlemde",
      tone: "progress",
      stagePermissions: ["workorder.stage"],
    },
    { key: "awaiting_parts", label: "Parça bekliyor", tone: "warning" },
    { key: "completed", label: "Tamamlandı", tone: "success" },
    { key: "closed", label: "Kapandı", final: true },
    { key: "cancelled", label: "İptal", final: true, tone: "danger" },
  ],
  fields: { complaint: "Şikâyet", total: "Tutar" },
  transitions: [
    { key: "plan", label: "Planla", from: ["open"], to: "planned" },
    {
      key: "start",
      label: "Başla",
      from: ["open", "planned"],
      to: "in_progress",
      requiredFields: ["complaint"],
    },
    {
      key: "await_parts",
      label: "Parça bekle",
      from: ["in_progress"],
      to: "awaiting_parts",
    },
    {
      key: "resume",
      label: "Devam et",
      from: ["awaiting_parts"],
      to: "in_progress",
      requires: [{ key: "parts.arrived" }],
    },
    {
      key: "complete",
      label: "Tamamla",
      from: ["in_progress"],
      to: "completed",
      guard: "total > 0",
      guardMessage: "Tutar sıfır olamaz.",
      actions: ["stock.issue"],
    },
    { key: "close", label: "Kapat", from: ["completed"], to: "closed" },
    {
      key: "reopen",
      label: "Yeniden aç",
      from: ["closed"],
      to: "in_progress",
      permissions: ["workorder.reopen"],
      reason: "required",
    },
    {
      key: "cancel",
      label: "İptal et",
      from: "any",
      to: "cancelled",
      reason: "optional",
    },
  ],
  stageSets: [
    {
      key: "body",
      label: "Kaporta",
      stages: [
        { key: "disassembly", label: "Söküm", state: "in_progress" },
        {
          key: "paint",
          label: "Boya",
          state: "in_progress",
          expectedMinutes: 90,
        },
        { key: "waiting", label: "Bekliyor", state: "awaiting_parts" },
      ],
    },
  ],
  externalCodes: {},
};

/** A shipment's flow with a carrier's status codes. */
const SHIPMENT: WorkflowDefinition = {
  key: "shipping.shipment",
  subjectType: SHIP,
  label: "Gönderi",
  initial: "ready",
  states: [
    { key: "ready", label: "Hazır" },
    { key: "on_way", label: "Yolda" },
    { key: "delivered", label: "Teslim edildi", final: true },
  ],
  transitions: [
    { key: "send", label: "Gönder", from: ["ready"], to: "on_way" },
    { key: "deliver", label: "Teslim et", from: ["on_way"], to: "delivered" },
  ],
  externalCodes: {
    "cargo.yurtici": { YOLDA: "on_way", "TESLİM EDİLDİ": "delivered" },
  },
};

/** The program's registry: the package's own and the owner's permissions. */
const REGISTRY = mergePermissions(
  WORKFLOW_PERMISSIONS,
  definePermissions([
    { key: "workorder.reopen", label: "İş emrini yeniden açma" },
    { key: "workorder.stage", label: "Aşama değiştirme" },
  ])
);

export { ORDER, REGISTRY, SHIP, SHIPMENT, WORK_ORDER };
