import { useState, type ReactNode } from "react";
import { type HomeData, type Session } from "./api";
import { Link, type Route } from "./routes";
import { Button } from "./ui";
const destinations = [{ page: "home", href: "/", label: "Home", icon: "⌂" }, { page: "groups", href: "/groups", label: "Groups", icon: "◫" },
    { page: "inbox", href: "/notifications", label: "Inbox", icon: "▤" }, { page: "history", href: "/history", label: "History", icon: "◷" }];
export function AppShell({ session, route, home, children, signOut }: {
    session: Session;
    route: Route;
    home: HomeData | null;
    children: ReactNode;
    signOut: () => void;
}) {
    const [account, setAccount] = useState(false);
    const active = route.page === "group" ? "groups" : route.page;
    return <div className="app-layout">
    <a className="skip-link" href="#main-content">Skip to content</a>
    <aside className="app-sidebar"><Link className="brand" href="/" aria-label="RoomSync Home"><span className="brand-mark" aria-hidden="true">R</span>RoomSync</Link>
      <p className="sidebar-caption">A little clarity,<br />for your shared home.</p>
      <nav className="global-navigation" aria-label="Main navigation">{destinations.map(item => <Link key={item.page} href={item.href} aria-current={active === item.page ? "page" : undefined}>
        <span className="nav-icon" aria-hidden="true">{item.icon}</span><span>{item.label}</span>{item.page === "inbox" && home && home.unread_count > 0 && <span className="nav-count" aria-label={`${home.unread_count} unread updates`}>{home.unread_count}</span>}
      </Link>)}</nav><div className="sidebar-note"><span className="status-dot"/>Shared records. Clear next steps.</div>
    </aside>
    <div className="app-body"><header className="app-topbar"><Link className="mobile-brand brand" href="/"><span className="brand-mark" aria-hidden="true">R</span>RoomSync</Link>
      <p className="topbar-context">Your household, on the same page.</p><div className="account-menu"><Button intent="quiet" aria-expanded={account} aria-controls="account-options" onClick={() => setAccount(!account)}><span className="avatar" aria-hidden="true">{session.viewer.display_name.slice(0, 1)}</span>{session.viewer.display_name}<span aria-hidden="true">⌄</span></Button>
        {account && <div className="account-options" id="account-options"><p>Signed in as <strong>{session.viewer.display_name}</strong></p><Button intent="quiet" onClick={signOut}>Sign out</Button></div>}
      </div></header><main id="main-content" tabIndex={-1}>{children}</main><footer className="app-footer">RoomSync records shared expenses and members’ decisions. It never moves money.</footer></div>
  </div>;
}
