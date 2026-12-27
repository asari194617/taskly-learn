import { ArrowRight, RefreshCcw } from "lucide-react";
import { BookMark } from "./BookMark";
import { Mascot } from "./Mascot";
import { ScienceSketches } from "./ScienceSketches";
import "./Login.css";

type LoginProps = {
  admin?: boolean;
  error?: "auth" | "forbidden";
};

export function Login({ admin = false, error }: LoginProps) {
  return (
    <main className="learn-login">
      <div className="login-sheet">
        <div className="login-art" aria-hidden="true">
          <ScienceSketches />
          <Mascot mood={error ? "think" : "study"} className="login-mascot" />
        </div>
        <div className="login-content">
          <h1>
            <BookMark />
            <span>
              Taskly <span>Learn</span>
            </span>
          </h1>
          {error === "forbidden" ? (
            <>
              <p role="alert">このアカウントでは管理画面を表示できません。</p>
              <a className="action" href="/">
                学習画面に戻る
              </a>
              <form action="/auth/logout" method="post">
                <button type="submit">
                  <RefreshCcw size={18} aria-hidden="true" />
                  アカウントを変更
                </button>
              </form>
            </>
          ) : (
            <>
              {error === "auth" && (
                <p role="alert">ログインできませんでした。もう一度お試しください。</p>
              )}
              <a className="action" href={admin ? "/auth/start?returnTo=admin" : "/auth/start"}>
                Taskly でログイン <ArrowRight aria-hidden="true" size={21} strokeWidth={3} />
              </a>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
