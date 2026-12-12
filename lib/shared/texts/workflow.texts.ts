import type { TransitionKind } from "../../types/workflow";
import type { WorkflowRefusal } from "../errors/workflow-error";

/** Every user-facing text of the package, in Turkish; a program overrides any of them. */
type WorkflowTexts = {
  errors: Record<WorkflowRefusal, string> & {
    /** A transition blocked by several things at once. */
    blockedMany: (count: number) => string;
  };
  /** The sentences of a definition's or an extension's problems, next to the path. */
  issues: {
    unknownField: (name: string) => string;
    required: string;
    notObject: string;
    notList: string;
    key: string;
    workflowKey: string;
    subjectType: string;
    source: string;
    label: string;
    tooLong: (max: number) => string;
    duplicate: (key: string) => string;
    taken: (key: string) => string;
    unknownState: (key: string) => string;
    unknownTransition: (key: string) => string;
    unknownStage: (key: string) => string;
    statesEmpty: string;
    initialFinal: string;
    fromEmpty: string;
    fromIncludesTo: string;
    tone: string;
    order: string;
    boolean: string;
    reason: string;
    reasonLowered: string;
    guard: string;
    guardsUnavailable: string;
    fieldName: string;
    hostKey: string;
    permissionKey: string;
    unknownPermission: (key: string) => string;
    unknownRequirement: (key: string) => string;
    unknownAction: (key: string) => string;
    definitionTransition: string;
    stagesEmpty: string;
    stageSetKey: string;
    minutes: string;
    json: string;
    externalCode: string;
  };
  /** Why a transition cannot be taken, as the buttons' hints show it. */
  blockers: {
    permission: string;
    field: (label: string) => string;
    requirement: string;
    guard: string;
  };
  kind: Record<TransitionKind, string>;
  source: { user: string; system: string };
  /** The package's permission as the role editor lists it (`WORKFLOW_PERMISSIONS`). */
  permissions: { group: string; manage: string };
};

/** The package's texts. */
const WORKFLOW_TEXTS: WorkflowTexts = {
  errors: {
    invalidDefinition:
      "Akış tanımında düzeltilmesi gereken yerler var. İşaretli alanları düzeltip yeniden kaydedin.",
    invalidInput:
      "İstek eksik ya da hatalı. Sayfayı yenileyip yeniden deneyin.",
    notFound:
      "Kayıt bulunamadı; silinmiş ya da başka bir yerde kaldırılmış olabilir. Listeyi yenileyin.",
    notStarted:
      "Bu kaydın akışı başlatılmamış. Kaydı yeniden açın; sürerse destek ekibine yazın.",
    alreadyStarted: "Bu kaydın akışı zaten başlatılmış.",
    unknownState:
      "Kayıt artık akışta olmayan bir durumda. Akışı düzenleyip durumu geri ekleyin ya da destek ekibine yazın.",
    unknownTransition:
      "Bu işlem akışta yok; akış değişmiş olabilir. Kaydı yeniden açın.",
    notFromState:
      "Bu işlem kaydın şimdiki durumunda yapılamaz; kayıt başka bir yerde değişmiş olabilir. Kaydı yeniden açın.",
    noTransition:
      "Kaydı bu duruma götüren bir işlem yok. Önce ara durumlardan geçirin ya da akışı düzenleyin.",
    ambiguousTransition:
      "Kaydı bu duruma götüren birden çok işlem var. Hangisini yapacağınızı seçin.",
    blocked: "Bu işlem şimdi yapılamaz; şartları sağlayıp yeniden deneyin.",
    reasonRequired: "Bu işlem için gerekçe yazmanız gerekiyor.",
    unknownStage:
      "Bu aşama kaydın aşama setinde yok; set değişmiş olabilir. Kaydı yeniden açın.",
    unknownStageSet:
      "Kaydın aşama seti bulunamadı; silinmiş olabilir. Kayıt türüne yeniden bir aşama seti seçin.",
    sameStage: "Kayıt zaten bu aşamada.",
    stateInUse:
      "Bu durum kullanılıyor: bekleyen kayıtlar, aşama setleri ya da durum kodu eşlemeleri ona bağlı. Önce onları başka bir duruma geçirin.",
    stageInUse:
      "Bu aşama seti kullanılıyor: bekleyen kayıtlar ya da durum kodu eşlemeleri onun aşamalarına bağlı. Önce kayıtları başka bir aşamaya geçirin ya da eşlemeyi değiştirin.",
    keyTaken:
      "Bu anahtar zaten kullanılıyor. Başka bir anahtar verin ya da var olanı düzenleyin.",
    forbidden: "Bu işlem için yetkiniz yok; yöneticinizden yetki isteyin.",
    blockedMany: (count) =>
      `Bu işlem şimdi yapılamaz: ${String(count)} şart sağlanmadı. Şartları sağlayıp yeniden deneyin.`,
  },
  issues: {
    unknownField: (name) => `Bilinmeyen alan: “${name}”.`,
    required: "Bu alan zorunlu.",
    notObject: "Bir nesne olmalı.",
    notList: "Bir liste olmalı.",
    key: "Anahtar küçük harfle başlamalı; yalnız küçük İngilizce harf, rakam ve alt çizgi içermeli (en çok 64 karakter).",
    workflowKey:
      "Akış anahtarı “kısa_ad.ad” biçiminde olmalı (ör. workorder.work_order; en çok 64 karakter).",
    subjectType:
      "Kayıt türü “kısa_ad.varlık” biçiminde olmalı (ör. workorder.work_order; en çok 64 karakter).",
    source:
      "Kaynak “user” ya da “paket.ad” biçiminde olmalı (küçük harf, rakam, nokta, tire, alt çizgi; en çok 64 karakter).",
    label: "Ad boş olamaz; en çok 120 karakter.",
    tooLong: (max) => `En çok ${String(max)} karakter olabilir.`,
    duplicate: (key) => `“${key}” birden çok kez kullanılmış.`,
    taken: (key) => `“${key}” anahtarı akışta zaten var.`,
    unknownState: (key) => `“${key}” diye bir durum yok.`,
    unknownTransition: (key) => `“${key}” diye bir geçiş yok.`,
    unknownStage: (key) => `“${key}” diye bir aşama yok.`,
    statesEmpty: "En az bir durum gerekli.",
    initialFinal: "Başlangıç durumu son durum olamaz.",
    fromEmpty: "Geçişin çıkacağı en az bir durum gerekli.",
    fromIncludesTo:
      "Geçiş girdiği durumdan çıkamaz; çıkış durumlarından hedef durumu kaldırın.",
    tone: "Renk neutral, info, progress, success, warning ya da danger olmalı.",
    order: "Sıra bir tam sayı olmalı.",
    boolean: "Evet ya da hayır olmalı.",
    reason: "Gerekçe kuralı none, optional ya da required olmalı.",
    reasonLowered:
      "Gerekçe kuralı yalnız sıkılaştırılabilir: zorunlu gerekçe isteğe bağlı yapılamaz.",
    guard: "Koşul boş olamaz; en çok 2000 karakter.",
    guardsUnavailable:
      "Bu programda koşul hesaplayıcı bağlı değil; geçişe koşul yazılamaz.",
    fieldName:
      "Alan adı harf ya da alt çizgiyle başlamalı; harf, rakam, alt çizgi ve nokta içerebilir (en çok 64 karakter).",
    hostKey: "Anahtar boşluk içermemeli; en çok 128 karakter.",
    permissionKey:
      "Yetki anahtarı küçük harfle başlamalı; küçük harf ve rakamlardan oluşan sözcükler nokta ya da tireyle ayrılmalı (ör. workorder.reopen; en çok 120 karakter).",
    unknownPermission: (key) =>
      `Program “${key}” diye bir yetki tanımıyor; rol düzenleyicideki yetkilerden birini seçin.`,
    unknownRequirement: (key) => `Program “${key}” diye bir şart tanımıyor.`,
    unknownAction: (key) => `Program “${key}” diye bir işlem tanımıyor.`,
    definitionTransition:
      "Akışın kendi geçişi kapatılamaz; yalnız sonradan eklenen geçişler kapatılabilir.",
    stagesEmpty: "Aşama setinde en az bir aşama gerekli.",
    stageSetKey:
      "Aşama seti anahtarı harf ya da rakamla başlamalı; harf, rakam, alt çizgi, nokta ve tire içerebilir (en çok 64 karakter).",
    minutes:
      "Beklenen süre sıfır ya da daha büyük bir tam sayı olmalı (dakika).",
    json: "Bir JSON nesnesi olmalı.",
    externalCode: "Durum kodu boş olamaz; en çok 64 karakter.",
  },
  blockers: {
    permission: "Bu işlem için yetkiniz yok; yöneticinizden yetki isteyin.",
    field: (label) => `“${label}” alanı boş. Doldurup yeniden deneyin.`,
    requirement: "Bu işlemin bir şartı henüz sağlanmadı.",
    guard: "Bu işlemin koşulu henüz sağlanmadı.",
  },
  kind: {
    start: "Başladı",
    transition: "Durum değişti",
    stage: "Aşama değişti",
  },
  source: { user: "Kullanıcı", system: "Sistem" },
  permissions: {
    group: "Durum akışları",
    manage:
      "Durum akışlarını, aşama setlerini ve durum kodu eşlemelerini düzenleme",
  },
};

/** What a program may override: any text of any group. */
type WorkflowTextOverrides = {
  [Group in keyof WorkflowTexts]?: Partial<WorkflowTexts[Group]>;
};

/** The package's texts with a program's overrides laid over them, group by group. */
const withWorkflowTexts = (
  overrides: WorkflowTextOverrides = {}
): WorkflowTexts => ({
  errors: { ...WORKFLOW_TEXTS.errors, ...overrides.errors },
  issues: { ...WORKFLOW_TEXTS.issues, ...overrides.issues },
  blockers: { ...WORKFLOW_TEXTS.blockers, ...overrides.blockers },
  kind: { ...WORKFLOW_TEXTS.kind, ...overrides.kind },
  source: { ...WORKFLOW_TEXTS.source, ...overrides.source },
  permissions: { ...WORKFLOW_TEXTS.permissions, ...overrides.permissions },
});

export type { WorkflowTextOverrides, WorkflowTexts };
export { WORKFLOW_TEXTS, withWorkflowTexts };
