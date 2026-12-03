import { createContext, useContext } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { todayInSeoul, type EventTimes, type WeekScheduleItem } from "./schedule";
export type { WeekScheduleItem } from "./schedule";

export const OVERVIEW_PATH = "/api/overview?include_reporting=false";

export const AsOfContext = createContext<{ asOf: string; setAsOf: (v: string) => void }>({
  asOf: todayInSeoul(),
  setAsOf: () => {},
});
export const useAsOf = () => useContext(AsOfContext);

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { headers: { "Content-Type": "application/json" }, ...init });
  if (!res.ok) {
    const text = await res.text();
    let detail = text;
    try { detail = JSON.parse(text).detail ?? text; } catch { /* plain text */ }
    throw new Error(detail || res.statusText);
  }
  return res.json();
}

export function useApi<T>(path: string | null, withAsOf = true, refetchInterval?: number) {
  const { asOf } = useAsOf();
  const url = path && withAsOf ? `${path}${path.includes("?") ? "&" : "?"}as_of=${asOf}` : path;
  return useQuery<T>({ queryKey: [url], queryFn: () => request<T>(url!), enabled: !!url, refetchInterval });
}

export function useAction<B = unknown>(method: "POST" | "PUT" = "POST") {
  const qc = useQueryClient();
  const { asOf } = useAsOf();
  return useMutation({
    mutationFn: ({ path, body }: { path: string; body?: B }) =>
      request(`${path}${path.includes("?") ? "&" : "?"}as_of=${asOf}`, {
        method, body: body ? JSON.stringify(body) : undefined,
      }),
    onSuccess: () => qc.invalidateQueries(),
  });
}

// ── 타입 ──────────────────────────────────────────────────────────────
export type Level = "auto" | "review" | "block";
export interface Finding { code: string; level: Level; label: string; detail: string }
export interface Meta {
  badges: { review: number; auto: number; leads: number };
  events: { id: string; name: string; date?: string }[];
}

export interface EventRow extends EventTimes {
  event_id: string; name: string; date: string; type: string; applied: number; attended: number;
  first_touch_days: number | null; first_touch_on_target: boolean; messages: number; pending: number; approved: number; sent: number;
  thanks_sent: number; explicit: number; mix: { explicit: number; inferred: number; generic: number };
  followups: number; articles: number; leads: number;
  survey_responses: number; stage: "not_started" | "review" | "nurture" | "complete";
  closed: boolean; closed_at: string | null; followups_planned: boolean;
  followups_due_on: string; followups_checked_on: string | null;
  mail_ready?: number;
  next_approved_on?: string | null;
  lead_open_tasks?: number;
  onsite_enabled?: boolean;
  close_available?: boolean;
}

export interface Kpis {
  north_star: { value: number; base: number; label: string; target_pct: number };
  speed: { median_days: number | null; on_target: number; events: number; target_days: number };
  relevance: { explicit: number; inferred: number; generic: number; total: number; target_pct: number };
  reach: { articles_delivered: number; contacts_reached: number };
  leads: { total: number; triggers: number; mql: number; open: number; overdue: number; sla_met: number;
    closed: number; simulated: number };
  lead_work?: { elapsed: number; on_time: number; overdue_open: number; upcoming_open: number;
    contacted_late: number; contacted: number; meetings_scheduled: number; simulated: number };
}
export interface Stage { key: string; label: string; count: number }
export interface Health {
  registrations: number; contacts: number; duplicates_merged: number; companies: number;
  company_variants_merged: number; survey_total: number; survey_identified: number;
  unidentified_contact_requests: number; questions_total: number; question_types: number; schemas: number;
  survey_target_pct: number;
}
export interface Overview {
  as_of: string; today?: string; events: EventRow[];
  badges: Meta["badges"];
  next_event: (EventTimes & { event_id: string; name: string; date: string; applied?: number }) | null;
  week_schedule?: WeekScheduleItem[];
  recent_activity?: OperationsActivity[];
  triage_mode?: "rule" | "llm";
  local_jobs?: boolean;
  automation?: AutomationRun | null;
  attention: { review: { code: string; label: string; level: Level; count: number }[]; auto_ready: number;
    mail_to_fix?: number; mail_to_review?: number;
    draft_groups?: { kind: "invite" | "d1" | "followup"; count: number }[];
    leads_overdue: number; leads_due_soon: number; answers_unreviewed: number; questions_to_review: number; events_not_closed: string[];
    approved_due: { event_id: string; name: string; count: number }[];
    followups_due: { event_id: string; name: string; due_on: string }[];
    today_events: (EventTimes & { event_id: string; name: string; onsite_enabled: boolean })[];
    pending_notes?: { event_id: string; name: string; count: number }[] };
}
export interface AutomationRun {
  as_of: string; finished_at: string;
  followups_checked: number; drafts_created: number; leads_created: number;
  leads_overdue: number; leads_due_soon: number;
  failures: { task: string; event_id: string | null; reason: string }[];
}

export interface OperationsActivity {
  id: number;
  at: string;
  kind: "event_closed" | "invite_drafts_created" | "followup_drafts_created" | "event_schedule_updated" |
    "registration_sync" | "survey_saved" | "mail_approved" | "mail_recorded" | "lead_contacted" | "question_reviewed" | "followup_check";
  event_id?: string;
  count?: number;
  failure_count?: number;
}

export interface MessageRow {
  id: string; event_id: string; kind: string; kind_label: string; name: string; company: string; title: string;
  event_name?: string; created_at?: string | null; recorded_on?: string | null;
  email: string; consent: boolean; subject: string; scheduled_on: string; status: string; level: Level;
  findings: Finding[]; tags: string[]; relevance: "explicit" | "inferred" | "generic"; edited: boolean;
}
export interface PersonBrief {
  email: string; name: string; company: string; title: string; audience: string | null; consent: boolean;
  attended: number; interests: string[]; score: number; stage: string; qualified: boolean;
  tier: number | null; tier_label: string | null;
}
export interface MessageDetail extends MessageRow {
  body: string; rationale: { type: string; title: string; detail: string }[]; person: PersonBrief;
  sent_at: string | null; approved_at: string | null;
}
export interface Signal { label: string; points: number; kind: "fit" | "engagement" | "trigger" }
export interface TimelineItem {
  date: string; type: string; title: string; detail: string | null; status?: string;
  message_id?: string; event_id?: string;
}
export interface ContactDetail extends PersonBrief {
  score_detail: { total: number; fit: number; engagement: number; stage: string; signals: Signal[]; triggers: string[] };
  attendances: { event_id: string; event: string; date: string; attended: boolean; question: string | null }[];
  timeline: TimelineItem[]; peers: PersonBrief[]; insight: Insight; account_insight: AccountInsight;
}
export type LeadContactOutcome = "answered" | "materials_sent" | "meeting_scheduled" | "declined";

export interface LeadQuestionMail {
  status: "pending" | "approved" | "recorded" | "skipped";
  date: string; date_kind: "recorded" | "scheduled"; subject: string;
  contents: "answer" | "referral" | "unverified";
  draft_id?: string | null; kind?: string;
}

export interface Lead {
  email: string; event_id: string; reasons: string[]; priority: number; created_on: string; due_on: string;
  assignee?: string | null;
  assignment_available?: boolean;
  related_event_ids?: string[]; latest_request_event_id?: string | null; latest_request_event?: string | null;
  latest_request?: { source: "note" | "survey" | "question" | "contact"; event_id: string; event: string;
    date: string; text: string | null; evidence?: string | null; source_date?: string | null } | null;
  status: string; contacted_on: string | null; note: string | null; simulated: boolean; name: string; company: string; title: string;
  outcome?: LeadContactOutcome | null; follow_up_id?: number; follow_up_note?: string | null;
  event: string; days_left: number; insight: Insight; account_insight: AccountInsight; sla: "met" | "late" | "overdue" | "due_soon" | "on_track";
  card: { score: number; fit: number; engagement: number; stage: string; signals: Signal[]; tier: number | null; tier_label: string | null;
    questions: { event_id?: string; event: string; date?: string; question: string; answer?: string; next_articles?: string[];
      needs_sales?: boolean; sales_reason?: string; reference?: string; message?: LeadQuestionMail }[];
    surveys: { event_id?: string; event: string; date?: string; satisfaction: number; adoption: string; wanted_topic: string; wants_contact: boolean }[];
    prior_contacts: string[]; sent: string[];
    staff_notes?: { event?: string; date: string; staff: string; note: string; follow_up: boolean; request?: string | null }[]; consent_sales?: boolean | null };
}
export interface Account {
  account: string; key: string; contacts: number; attendances: number; max_score: number; qualified: number;
  members: { email: string; name: string; title: string; score: number }[]; insight?: AccountInsight;
}
export interface Gap {
  topics: { topic: string; questions: number; interest: number; articles: number }[];
  audiences: { audience: string; attendees: number; articles: number; attendee_share: number; article_share: number }[];
}

export interface PathStep { node?: string; type?: string; rel?: string; label?: string }
export interface Insight {
  buying_role: string | null; role_desc: string | null; industry: string | null; sector: string | null;
  stage: string | null; stage_trend: string | null; stage_paths: PathStep[][];
  products: { product: string; weight: number; paths: PathStep[][] }[]; next_action: string; action_basis?: string | null;
  case_articles: { no: number; title: string; url: string }[];
}
export interface AccountInsight {
  account: string; key: string; industry: string | null; sector: string | null;
  roles: Record<string, { email: string; name: string; title: string }[]>; missing_core: string[];
  committee_complete: boolean; stage: string | null; products: string[]; action: string | null;
}
