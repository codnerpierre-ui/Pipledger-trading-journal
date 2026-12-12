"use client";

import { Component, type ReactNode } from "react";

/** If the TradingView-engine chart fails to start, show the classic chart instead. */
export class ChartBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("TradingView chart failed, using the classic chart", error);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
