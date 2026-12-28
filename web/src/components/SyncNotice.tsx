import { CloudOff, CloudUpload } from "lucide-react";
import "./SyncNotice.css";

export function SyncNotice({
  disconnected,
  pending,
  failed,
  retry,
}: {
  disconnected: boolean;
  pending: number;
  failed: number;
  retry: () => void;
}) {
  if (!disconnected && !pending && !failed) return null;
  return (
    <aside className="learn-sync" aria-label="学習の同期">
      {disconnected ? <CloudOff aria-hidden /> : <CloudUpload aria-hidden />}
      <p role="status">
        {disconnected && "接続できないため、端末に保存した教材を表示しています。"}
        {pending > 0 && ` 解答 ${pending} 件を端末に保存しました。接続でき次第、採点します。`}
        {failed > 0 && ` 採点できなかった解答が ${failed} 件あります。`}
      </p>
      {pending > 0 && !disconnected && (
        <button type="button" onClick={retry}>
          今すぐ同期
        </button>
      )}
    </aside>
  );
}
