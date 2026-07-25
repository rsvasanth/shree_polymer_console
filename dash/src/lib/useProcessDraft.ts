import { frappe } from "@/lib/frappe";

// Reusable save-draft client for process screens. Backend: Console Process Draft
// + the api.py draft endpoints. Drafts are private to the current user (the
// backend scopes every call to frappe.session.user). Saving pushes NOTHING to
// Ops/Legacy — the real submission stays with the screen's Submit; the draft is
// deleted on success.
const M = "shree_polymer_console.shree_polymer_console.api.";

export interface ProcessDraft {
  name: string;
  process_code: string;
  draft_label?: string;
  scan_key?: string;
  modified: string;
}

export interface LoadedDraft {
  name: string;
  process_code: string;
  scan_key?: string;
  draft_label?: string;
  reference_id?: string;
  payload: any;
}

export function useProcessDraft(processCode: string) {
  const saveDraft = async (
    payload: any,
    opts: { scanKey?: string; label?: string; name?: string } = {}
  ): Promise<{ name: string; modified: string }> => {
    const res = await frappe.call(M + "save_process_draft", {
      process_code: processCode,
      payload: JSON.stringify(payload ?? {}),
      scan_key: opts.scanKey ?? null,
      label: opts.label ?? null,
      name: opts.name ?? null,
    });
    return res.message as { name: string; modified: string };
  };

  const listDrafts = async (): Promise<ProcessDraft[]> => {
    const res = await frappe.call(M + "list_process_drafts", { process_code: processCode });
    return (res.message?.drafts ?? []) as ProcessDraft[];
  };

  const loadDraft = async (name: string): Promise<LoadedDraft> => {
    const res = await frappe.call(M + "get_process_draft", { name });
    return res.message as LoadedDraft;
  };

  const findByScan = async (scanKey: string): Promise<ProcessDraft | null> => {
    if (!scanKey) return null;
    const res = await frappe.call(M + "find_draft_by_scan", {
      process_code: processCode,
      scan_key: scanKey,
    });
    return (res.message?.draft ?? null) as ProcessDraft | null;
  };

  const deleteDraft = async (name: string): Promise<void> => {
    await frappe.call(M + "delete_process_draft", { name });
  };

  return { saveDraft, listDrafts, loadDraft, findByScan, deleteDraft };
}
