import { pick } from "@/lib/pick";
import FilterBar from "@/components/ui/FilterBar";
import { requireAdminPage } from "@/lib/admin-page";
import { countFeedbackByStatus, listFeedbackForAdmin } from "@/lib/services/feedback";
import { FEEDBACK_KINDS, FEEDBACK_KIND_LABEL, FEEDBACK_STATUSES, FEEDBACK_STATUS_LABEL } from "@/lib/feedback-rules";
import { SectionHeading } from "@/components/ui/Panel";
import FeedbackManager from "./FeedbackManager";

export default async function AdminFeedbackPage({ searchParams }: { searchParams: Promise<{ status?: string; kind?: string }> }) {
  await requireAdminPage("feedback");
  const sp = await searchParams;
  const status = pick(sp.status, FEEDBACK_STATUSES);
  const kind = pick(sp.kind, FEEDBACK_KINDS);
  const [items, counts] = await Promise.all([listFeedbackForAdmin({ status, kind }), countFeedbackByStatus()]);

  return (
    <div className="space-y-6">
      <div>
        <SectionHeading>Feedback</SectionHeading>
        <p className="font-sans text-[13px] text-bk-body pl-[19px]">
          Feature ideas and problem reports from visitors and users. Set a status and, if you like, leave a note. A signed-in sender is
          notified when you mark it planned, done or won&apos;t do. Senders can ask to have their message removed: delete it here.
        </p>
      </div>

      <FilterBar
        showSearch={false}
        className=""
        filters={[
          { key: "status", label: "Status", options: FEEDBACK_STATUSES.map((s) => ({ value: s, label: `${FEEDBACK_STATUS_LABEL[s]} (${counts[s] ?? 0})` })) },
          { key: "kind", label: "Kind", options: FEEDBACK_KINDS.map((k) => ({ value: k, label: FEEDBACK_KIND_LABEL[k] })) },
        ]}
      />

      <FeedbackManager
        items={items.map((f) => ({
          id: f.id, kind: f.kind, message: f.message, pageUrl: f.pageUrl, status: f.status, adminNote: f.adminNote,
          sender: f.sender, senderEmail: f.senderEmail, createdAt: f.createdAt.toISOString(),
        }))}
      />
      {items.length >= 100 && <p className="font-sans text-[12px] text-bk-muted">Showing the newest 100. Use the filters to narrow down.</p>}
    </div>
  );
}
