import { Component, useEffect, useState } from 'react';
import { reportError, reportLink } from '../lib/report';

/** A broken screen shows a way forward instead of a blank page — and the error is reported. */
export class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error, info) {
    reportError(error, `render${info?.componentStack ? ` ${String(info.componentStack).trim().split('\n')[0]?.trim()}` : ''}`);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="auth-main" style={{ minHeight: '60dvh' }}>
        <div className="card stack" style={{ maxWidth: 440, textAlign: 'center' }}>
          <h2 style={{ margin: 0 }}>Sahifada xatolik yuz berdi</h2>
          <p className="small muted" style={{ margin: 0 }}>
            Xato maktab ma’muriyatiga avtomatik yuborildi. Sahifani qayta yuklab ko‘ring.
          </p>
          <div className="row" style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
              Qayta yuklash
            </button>
            <WriteToMaker />
          </div>
        </div>
      </div>
    );
  }
}

/** «Dasturchiga yozish»: the platform maker's Telegram (works even when the rest of the page broke — plain fetch). */
function WriteToMaker() {
  const [href, setHref] = useState(null);
  useEffect(() => {
    let alive = true;
    fetch('/api/public/info', { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => alive && setHref(reportLink(d?.credit)))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  if (!href) return null;
  return (
    <a className="btn" href={href} target="_blank" rel="noopener noreferrer">
      Dasturchiga yozish
    </a>
  );
}
