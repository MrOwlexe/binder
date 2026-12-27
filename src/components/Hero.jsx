import React from 'react';

/** Заголовок розділу: головне світиться, решта в тіні. */
export function Hero({ lit, dim, children }) {
  return (
    <header className="hero">
      <h1><b>{lit}</b><br /><span>{dim}</span></h1>
      <div className="actions">{children}</div>
    </header>
  );
}
