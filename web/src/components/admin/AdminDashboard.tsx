import { Button } from "@openameba/spindle-ui/Button";
import { LinkButton } from "@openameba/spindle-ui/LinkButton";
import { Table } from "@openameba/spindle-ui/Table";
import { BookOpenCheck, CircleCheck, CircleMinus, LogOut, RefreshCw } from "lucide-react";
import { clearOfflineForLogout } from "../../lib/offline-learn";
import "./admin.css";

export type Report = {
  revision: string;
  providers: { sakura: boolean; openai: boolean };
  grading: { exact: number; alternative: number; reject: number; ai: number; pending: number };
  subjects: {
    id: string;
    title: string;
    units: { id: string; title: string; total: number; required: number }[];
  }[];
};

export type DashboardState =
  { status: "loading" } | { status: "failed"; code: number } | { status: "ready"; report: Report };

const counts = new Intl.NumberFormat("ja-JP");

function failure(code: number) {
  switch (code) {
    case 401:
    case 403:
      return "この画面を表示する権限がありません。";
    case 404:
      return "管理機能を利用できません。";
    case 429:
      return "アクセスが集中しています。しばらく待ってから更新してください。";
    default:
      return "データを取得できませんでした。通信環境を確認して更新してください。";
  }
}

function Curriculum({ subjects }: Pick<Report, "subjects">) {
  return (
    <section className="admin-panel">
      <h2>教材の登録状況</h2>
      {subjects.length === 0 && <p>登録された科目はありません。</p>}
      {subjects.map(({ id, title, units }) => (
        <Table.Frame borderTypes={["horizontal"]} key={id} rounded>
          <Table.Caption>{title}</Table.Caption>
          <Table.Header>
            <Table.Row>
              <Table.Head scope="col">単元</Table.Head>
              <Table.Head scope="col" align="right">
                必修
              </Table.Head>
              <Table.Head scope="col" align="right">
                全問題
              </Table.Head>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {units.length === 0 && (
              <Table.Row>
                <Table.Cell colSpan={3}>登録された単元はありません。</Table.Cell>
              </Table.Row>
            )}
            {units.map((unit) => (
              <Table.Row key={unit.id}>
                <Table.Head scope="row">{unit.title}</Table.Head>
                <Table.Cell align="right">{counts.format(unit.required)}問</Table.Cell>
                <Table.Cell align="right">{counts.format(unit.total)}問</Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
          <Table.Footer>
            <Table.Row>
              <Table.Head scope="row">合計</Table.Head>
              <Table.Cell align="right">
                {counts.format(units.reduce((n, u) => n + u.required, 0))}問
              </Table.Cell>
              <Table.Cell align="right">
                {counts.format(units.reduce((n, u) => n + u.total, 0))}問
              </Table.Cell>
            </Table.Row>
          </Table.Footer>
        </Table.Frame>
      ))}
    </section>
  );
}

function Grading({ grading }: Pick<Report, "grading">) {
  const entries = [
    ["模範解答と一致", grading.exact],
    ["別解と一致", grading.alternative],
    ["AIを使わず不正解", grading.reject],
    ["AIで判定", grading.ai],
    ["判定保留", grading.pending],
  ] as const;
  return (
    <section className="admin-panel">
      <h2>判定の内訳</h2>
      <p>このサーバーが起動してからの件数です。</p>
      <dl>
        {entries.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{counts.format(value)}件</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Providers({ providers }: Pick<Report, "providers">) {
  const entries = [
    ["さくらのAI Engine", providers.sakura],
    ["OpenAI（フォールバック）", providers.openai],
  ] as const;
  return (
    <section className="admin-panel">
      <h2>AIの設定状況</h2>
      <p>APIキーの登録状況を表示します。</p>
      <dl>
        {entries.map(([name, enabled]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd className={enabled ? "admin-configured" : undefined}>
              {enabled ? (
                <CircleCheck aria-hidden="true" size={18} />
              ) : (
                <CircleMinus aria-hidden="true" size={18} />
              )}
              {enabled ? "設定済み" : "未設定"}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function AdminDashboard({
  state,
  onRefresh,
}: {
  state: DashboardState;
  onRefresh: () => void;
}) {
  return (
    <div className="learn-admin">
      <header>
        <div className="admin-frame">
          <a href="/" className="admin-home">
            <BookOpenCheck aria-hidden="true" size={27} />
            Taskly Learn
          </a>
          <form
            action="/auth/logout"
            method="post"
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              void clearOfflineForLogout().then((confirmed) => {
                if (confirmed) form.submit();
              });
            }}
          >
            <Button
              type="submit"
              size="medium"
              variant="neutral"
              icon={<LogOut aria-hidden="true" size={18} />}
            >
              ログアウト
            </Button>
          </form>
        </div>
      </header>
      <main className="admin-frame">
        <div className="admin-actions">
          <h1>管理画面</h1>
          <Button
            type="button"
            size="medium"
            variant="contained"
            onClick={onRefresh}
            disabled={state.status === "loading"}
            icon={<RefreshCw aria-hidden="true" size={18} />}
          >
            更新
          </Button>
        </div>
        {state.status === "loading" && <p role="status">データを取得しています…</p>}
        {state.status === "failed" && (
          <>
            <p role="alert">{failure(state.code)}</p>
            {(state.code === 401 || state.code === 403) && (
              <div className="admin-login">
                <LinkButton href="/login?returnTo=admin" size="medium">
                  ログイン画面に戻る
                </LinkButton>
              </div>
            )}
          </>
        )}
        {state.status === "ready" && (
          <>
            <div className="admin-grid">
              <Curriculum subjects={state.report.subjects} />
              <div className="admin-sidebar">
                <Grading grading={state.report.grading} />
                <Providers providers={state.report.providers} />
              </div>
            </div>
            <p className="admin-release">
              APIのバージョン　<code>{state.report.revision || "未設定"}</code>
            </p>
          </>
        )}
      </main>
    </div>
  );
}
