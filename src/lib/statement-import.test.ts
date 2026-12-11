import { describe, expect, it } from "vitest";
import { cleanImported, decodeStatement, parseServerTime, usDst, parseStatement, toPair, toTradeRow } from "./statement-import";

// Trimmed copies of real statement layouts.
const MT4 = `<html><head><title>Statement: 2101234 - John Trader</title></head><body>
<div align=center><b>Demo Broker Ltd</b></div>
<table cellspacing=1 cellpadding=3 border=0>
<tr align=left><td colspan=2><b>Account: 2101234</b></td><td colspan=5><b>Name: John Trader</b></td><td colspan=2><b>Currency: USD</b></td></tr>
<tr align=left><td colspan=13><b>Closed Transactions:</b></td></tr>
<tr align=center bgcolor="#C0C0C0"><td>Ticket</td><td nowrap>Open Time</td><td>Type</td><td>Size</td><td>Item</td><td>Price</td><td>S / L</td><td>T / P</td><td nowrap>Close Time</td><td>Price</td><td>Commission</td><td>Taxes</td><td>Swap</td><td>Profit</td></tr>
<tr bgcolor="#FFFFFF" align=right><td>1001</td><td class=msdate nowrap>2024.03.01 08:00:00</td><td>balance</td><td colspan=10 align=left>Deposit</td><td class=mspt>10 000.00</td></tr>
<tr bgcolor="#E0E0E0" align=right><td title="[tp]">1002</td><td class=msdate nowrap>2024.03.04 10:15:00</td><td>buy</td><td class=mspt>0.50</td><td>eurusd.m</td><td style="mso-number-format:0\\.00000;">1.08400</td><td>1.08200</td><td>1.08800</td><td class=msdate nowrap>2024.03.04 14:30:12</td><td>1.08800</td><td class=mspt>-3.50</td><td class=mspt>0.00</td><td class=mspt>0.00</td><td class=mspt>200.00</td></tr>
<tr bgcolor="#FFFFFF" align=right><td title="[sl]">1003</td><td class=msdate nowrap>2024.03.05 09:00:00</td><td>sell</td><td class=mspt>1.00</td><td>GBPJPYpro</td><td>190.500</td><td>190.800</td><td>189.900</td><td class=msdate nowrap>2024.03.06 03:00:00</td><td>190.800</td><td class=mspt>-7.00</td><td class=mspt>0.00</td><td class=mspt>-4.10</td><td class=mspt>-1 998.67</td></tr>
<tr bgcolor="#E0E0E0" align=right><td>1004</td><td class=msdate nowrap>2024.03.06 11:00:00</td><td>buy limit</td><td class=mspt>0.10</td><td>eurusd</td><td>1.07000</td><td>1.06800</td><td>1.07500</td><td class=msdate nowrap>2024.03.07 11:00:00</td><td colspan=4>cancelled</td><td></td></tr>
<tr bgcolor="#FFFFFF" align=right><td>1005</td><td class=msdate nowrap>2024.03.07 15:00:00</td><td>buy</td><td class=mspt>2.00</td><td>US30.cash</td><td>39000.0</td><td>0.0</td><td>0.0</td><td class=msdate nowrap>2024.03.07 16:00:00</td><td>39100.0</td><td>0.00</td><td>0.00</td><td>0.00</td><td>200.00</td></tr>
<tr bgcolor="#E0E0E0" align=right><td>1006</td><td class=msdate nowrap>2024.03.08 12:00:00</td><td>sell</td><td class=mspt>0.20</td><td>GOLD</td><td>2160.50</td><td>0.00</td><td>0.00</td><td class=msdate nowrap>2024.03.08 13:00:00</td><td>2155.50</td><td>0.00</td><td>0.00</td><td>0.00</td><td>100.00</td></tr>
<tr align=right><td colspan=10>&nbsp;</td><td class=mspt>-10.50</td><td class=mspt>0.00</td><td class=mspt>-4.10</td><td class=mspt>-1 498.67</td></tr>
<tr><td colspan=13><b>Open Trades:</b></td></tr>
<tr align=center bgcolor="#C0C0C0"><td>Ticket</td><td nowrap>Open Time</td><td>Type</td><td>Size</td><td>Item</td><td>Price</td><td>S / L</td><td>T / P</td><td>&nbsp;</td><td>Price</td><td>Commission</td><td>Taxes</td><td>Swap</td><td>Profit</td></tr>
<tr bgcolor="#FFFFFF" align=right><td>1007</td><td class=msdate nowrap>2024.03.08 20:00:00</td><td>buy</td><td>0.10</td><td>audusd</td><td>0.66000</td><td>0.00000</td><td>0.00000</td><td>&nbsp;</td><td>0.66100</td><td>0.00</td><td>0.00</td><td>0.00</td><td>10.00</td></tr>
</table></body></html>`;

const MT5 = `<html><body><table>
<tr><th colspan="14"><div style="font: 14pt Tahoma"><b>Trade History Report</b></div></th></tr>
<tr align="left"><th colspan="3">Name:</th><th colspan="10"><b>Jane Doe</b></th></tr>
<tr align="left"><th colspan="3">Account:</th><th colspan="10"><b>51234567&nbsp;(USD, Some-Server, real, Hedge)</b></th></tr>
<tr><th colspan="14" style="height: 25px"><div><b>Positions</b></div></th></tr>
<tr bgcolor="#E5F0FC" align="center"><td nowrap><b>Time</b></td><td nowrap><b>Position</b></td><td nowrap><b>Symbol</b></td><td nowrap><b>Type</b></td><td class="hidden" colspan="8"></td><td nowrap><b>Volume</b></td><td nowrap><b>Price</b></td><td nowrap><b>S / L</b></td><td nowrap><b>T / P</b></td><td nowrap><b>Time</b></td><td nowrap><b>Price</b></td><td nowrap><b>Commission</b></td><td nowrap><b>Swap</b></td><td nowrap colspan="2"><b>Profit</b></td></tr>
<tr bgcolor="#FFFFFF" align="right"><td>2024.05.02 09:31:07</td><td>880011</td><td>XAUUSD</td><td>buy</td><td class="hidden" colspan="8"></td><td>0.1 / 0.1</td><td>2300.15</td><td>2295.00</td><td>2310.00</td><td>2024.05.02 11:02:44</td><td>2310.00</td><td>-0.70</td><td>0.00</td><td colspan="2">98.50</td></tr>
<tr bgcolor="#F7F7F7" align="right"><td>2024.05.03 16:00:00</td><td>880012</td><td>USDJPY</td><td>sell</td><td class="hidden" colspan="8"></td><td>0.5</td><td>153.100</td><td></td><td></td><td>2024.05.03 16:45:00</td><td>153.050</td><td>-2.50</td><td>0.00</td><td colspan="2">16.33</td></tr>
<tr><th colspan="14" style="height: 25px"><div><b>Orders</b></div></th></tr>
<tr bgcolor="#E5F0FC" align="center"><td nowrap><b>Open Time</b></td><td nowrap><b>Order</b></td><td nowrap><b>Symbol</b></td><td nowrap><b>Type</b></td><td nowrap><b>Volume</b></td><td nowrap><b>Price</b></td><td nowrap><b>S / L</b></td><td nowrap><b>T / P</b></td><td nowrap><b>Time</b></td><td nowrap><b>State</b></td><td nowrap><b>Comment</b></td></tr>
<tr bgcolor="#FFFFFF" align="right"><td>2024.05.02 09:31:07</td><td>990001</td><td>XAUUSD</td><td>buy</td><td>0.1 / 0.1</td><td>market</td><td></td><td></td><td>2024.05.02 09:31:07</td><td>filled</td><td></td></tr>
<tr><th colspan="14" style="height: 25px"><div><b>Deals</b></div></th></tr>
<tr bgcolor="#E5F0FC" align="center"><td><b>Time</b></td><td><b>Deal</b></td><td><b>Symbol</b></td><td><b>Type</b></td><td><b>Direction</b></td><td><b>Volume</b></td><td><b>Price</b></td><td><b>Order</b></td><td><b>Commission</b></td><td><b>Fee</b></td><td><b>Swap</b></td><td><b>Profit</b></td><td><b>Balance</b></td><td><b>Comment</b></td></tr>
<tr bgcolor="#FFFFFF" align="right"><td>2024.05.02 09:31:07</td><td>770001</td><td>XAUUSD</td><td>buy</td><td>in</td><td>0.1</td><td>2300.15</td><td>990001</td><td>-0.35</td><td>0.00</td><td>0.00</td><td>0.00</td><td>9 999.65</td><td></td></tr>
</table></body></html>`;

describe("statement import", () => {
  it("reads an MT4 detailed statement", () => {
    const s = parseStatement(MT4, 120);
    expect(s.platform).toBe("MT4");
    expect(s.login).toBe("2101234");
    expect(s.currency).toBe("USD");
    expect(s.trades.map((t) => t.ticket)).toEqual(["1002", "1003", "1005", "1006"]);
    const [a, b, dow, g] = s.trades;
    expect(a).toMatchObject({ pair: "EURUSD", direction: "LONG", lotSize: 0.5, entryPrice: 1.084, exitPrice: 1.088, stopLoss: 1.082, takeProfit: 1.088, profit: 200, costs: -3.5, closedBy: "tp" });
    expect(a.openedAt).toBe("2024-03-04T08:15:00.000Z"); // server time UTC+2
    expect(b).toMatchObject({ pair: "GBPJPY", direction: "SHORT", profit: -1998.67, costs: -11.1, closedBy: "sl" });
    expect(g).toMatchObject({ pair: "XAUUSD", direction: "SHORT", stopLoss: null, takeProfit: null });
    expect(dow).toMatchObject({ pair: "US30", lotSize: 2, entryPrice: 39000, exitPrice: 39100, profit: 200 }); // indices are journaled too
    expect(s.unsupported).toEqual({});
  });

  it("reads an MT5 report, skipping hidden cells and the orders and deals tables", () => {
    const s = parseStatement(MT5, 180);
    expect(s.platform).toBe("MT5");
    expect(s.login).toBe("51234567");
    expect(s.currency).toBe("USD");
    expect(s.trades.length).toBe(2);
    expect(s.trades[0]).toMatchObject({ ticket: "880011", pair: "XAUUSD", direction: "LONG", lotSize: 0.1, entryPrice: 2300.15, exitPrice: 2310, stopLoss: 2295, takeProfit: 2310, profit: 98.5, costs: -0.7 });
    expect(s.trades[0].closedAt).toBe("2024-05-02T08:02:44.000Z");
    expect(s.trades[1]).toMatchObject({ pair: "USDJPY", direction: "SHORT", stopLoss: null, takeProfit: null, profit: 16.33 });
  });

  it("decodes UTF-16 reports", () => {
    const text = "﻿<table><tr><td>Hi</td></tr></table>";
    const bytes = new Uint8Array(text.length * 2);
    for (let i = 0; i < text.length; i++) { bytes[i * 2] = text.charCodeAt(i) & 0xff; bytes[i * 2 + 1] = text.charCodeAt(i) >> 8; }
    expect(decodeStatement(bytes)).toBe("<table><tr><td>Hi</td></tr></table>");
    expect(decodeStatement(bytes.subarray(2))).toBe("<table><tr><td>Hi</td></tr></table>");
    expect(decodeStatement(new TextEncoder().encode("a,b\n1,2"))).toBe("a,b\n1,2");
  });

  it("reads a CSV with the same columns", () => {
    const csv = `Ticket;Open Time;Type;Volume;Symbol;Open Price;S/L;T/P;Close Time;Close Price;Commission;Swap;Profit
55;2024-06-03 10:00:00;Sell;0.30;EURGBP;0.85000;0.85200;0.84600;2024-06-03 12:00;0.84600;-2.10;0;152.30
56;2024-06-04 10:00:00;deposit;;;;;;;;;;5000`;
    const s = parseStatement(csv, 0);
    expect(s.platform).toBe("CSV");
    expect(s.trades.length).toBe(1);
    expect(s.trades[0]).toMatchObject({ ticket: "55", pair: "EURGBP", direction: "SHORT", lotSize: 0.3, exitPrice: 0.846, profit: 152.3, costs: -2.1, openedAt: "2024-06-03T10:00:00.000Z" });
    expect(s.ignored).toBe(1);
  });

  it("reads prop firm CSV exports (FTMO-style columns, European numbers, ISO times)", () => {
    const ftmo = [
      "Ticket;Open;Type;Volume;Symbol;Price;SL;TP;Close;Price;Swap;Commissions;Profit;Pips;Trade duration in seconds",
      "51234;2026-12-01 09:15:02;buy;1,5;EURUSD;1,08542;1,08300;1,09000;2026-12-01 11:02:40;1,08700;0;-7,5;237,00;15,8;6458",
      "51235;2026-12-02T14:00:00Z;sell;0.2;US100.cash;21050.5;21100;20900;2026-12-02T15:30:00Z;21000.5;0;0;10.00;;5400",
    ].join("\n");
    const p = parseStatement(ftmo, 120);
    expect(p.platform).toBe("CSV");
    expect(p.trades.length).toBe(2);
    expect(p.trades[0]).toMatchObject({ ticket: "51234", pair: "EURUSD", direction: "LONG", lotSize: 1.5, entryPrice: 1.08542, exitPrice: 1.087, stopLoss: 1.083, profit: 237, costs: -7.5 });
    expect(p.trades[0].openedAt).toBe("2026-12-01T07:15:02.000Z"); // server time UTC+2
    expect(p.trades[1]).toMatchObject({ pair: "NAS100", direction: "SHORT", openedAt: "2026-12-02T14:00:00.000Z" }); // own zone kept
  });

  it("reads day-first dates and Long/Short columns", () => {
    const csv = "Position;Opening time;Long/Short;Lots;Symbol;Entry price;Closing time;Exit price;Profit\n9;03.12.2026 08:00;Long;0.1;XAUUSD;2650.1;03.12.2026 09:30;2655.1;50";
    const p = parseStatement(csv, 0);
    expect(p.trades[0]).toMatchObject({ pair: "XAUUSD", direction: "LONG", openedAt: "2026-12-03T08:00:00.000Z", exitPrice: 2655.1 });
  });

  it("knows US summer time", () => {
    expect(usDst(Date.UTC(2025, 2, 9, 6, 59))).toBe(false);
    expect(usDst(Date.UTC(2025, 2, 9, 7))).toBe(true);
    expect(usDst(Date.UTC(2025, 10, 2, 5, 59))).toBe(true);
    expect(usDst(Date.UTC(2025, 10, 2, 6))).toBe(false);
  });

  it("maps broker symbols to pairs", () => {
    expect(toPair("eurusd.m")).toBe("EURUSD");
    expect(toPair("GBPJPYpro")).toBe("GBPJPY");
    expect(toPair("XAUUSD#")).toBe("XAUUSD");
    expect(toPair("GOLDmicro")).toBe("XAUUSD");
    expect(toPair("SILVER")).toBe("XAGUSD");
    expect(toPair("NAS100")).toBe("NAS100");
    expect(toPair("US100.cash")).toBe("NAS100");
    expect(toPair("USOIL")).toBe("USOIL");
    expect(toPair("AAPL.US")).toBe("AAPL.US");
    expect(parseServerTime("2024.01.15 00:30", 120)).toBe(Date.UTC(2024, 0, 14, 22, 30));
    // New York close servers: UTC+2 in winter, UTC+3 in US summer time
    expect(parseServerTime("2024.01.15 00:00", "ny")).toBe(Date.UTC(2024, 0, 14, 22));
    expect(parseServerTime("2024.07.15 00:00", "ny")).toBe(Date.UTC(2024, 6, 14, 21));
    expect(parseServerTime("2024.03.10 12:00", "ny")).toBe(Date.UTC(2024, 2, 10, 9)); // DST started that morning
    expect(parseServerTime("2024.03.09 12:00", "ny")).toBe(Date.UTC(2024, 2, 9, 10));
  });

  it("validates what the browser sends and builds journal rows", () => {
    const s = parseStatement(MT4, 120);
    const clean = cleanImported([...s.trades.filter((t) => t.pair !== "US30"), { ...s.trades[0], pair: "" }, { ...s.trades[0], lotSize: -1 }, "x"]);
    expect(clean.length).toBe(3);
    const tp = toTradeRow(clean[0], { login: s.login, account: "FTMO" });
    expect(tp).toMatchObject({ externalId: "2101234:1002", status: "CLOSED", exitReason: "TP", pnl: 196.5, fees: 3.5, pnlPips: 40, account: "FTMO", tags: ["imported"] });
    expect(tp.initialRisk).toBe(100);
    expect(toTradeRow(clean[1], { login: null, account: null })).toMatchObject({ externalId: "1003", exitReason: "SL", pnl: -2009.77, fees: 11.1 });
    expect(toTradeRow(clean[2], { login: null, account: null }).exitReason).toBe("MANUAL");
  });
});
