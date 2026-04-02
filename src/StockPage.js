import { useState, useEffect } from "react";

const SUPABASE_URL = "https://ffzynpmrewubjvkytgsw.supabase.co";
const SUPABASE_KEY = "sb_publishable_h0chPLTKLFZsMVsMn755Cw_5d5scRoW";

const headers = {
  "Content-Type": "application/json",
  "apikey": SUPABASE_KEY,
  "Authorization": "Bearer " + SUPABASE_KEY,
  "Prefer": "return=representation",
};

async function apiGet(table, params) {
  var url = SUPABASE_URL + "/rest/v1/" + table + "?" + (params || "") + "&order=id.asc";
  var res = await fetch(url, { headers });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}
async function apiInsert(table, row) {
  var res = await fetch(SUPABASE_URL + "/rest/v1/" + table, {
    method: "POST", headers, body: JSON.stringify(row),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}
async function apiUpdate(table, id, row) {
  var res = await fetch(SUPABASE_URL + "/rest/v1/" + table + "?id=eq." + id, {
    method: "PATCH", headers, body: JSON.stringify(row),
  });
  if (!res.ok) throw new Error(await res.text());
  var text = await res.text();
  return text ? JSON.parse(text) : {};
}
async function apiDelete(table, id) {
  var res = await fetch(SUPABASE_URL + "/rest/v1/" + table + "?id=eq." + id, {
    method: "DELETE", headers,
  });
  if (!res.ok) throw new Error(await res.text());
}

async function getPricesFromEdgeFunction(stockCodes, appKey, appSecret) {
  var res = await fetch(
    "https://ffzynpmrewubjvkytgsw.supabase.co/functions/v1/get-stock-price",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + SUPABASE_KEY,
        "apikey": SUPABASE_KEY,
      },
      body: JSON.stringify({ stockCodes, appKey, appSecret }),
    }
  );
  var data = await res.json();
  if (data.error) throw new Error(data.error);
  return data.prices || data;
}

function formatNum(n) {
  if (!n && n !== 0) return "0";
  return Number(n).toLocaleString("ko-KR");
}
function formatRate(n) {
  if (!n && n !== 0) return "0.00%";
  return (n >= 0 ? "+" : "") + n.toFixed(2) + "%";
}
function rateColor(n) {
  if (n > 0) return "#dc2626";
  if (n < 0) return "#2563eb";
  return "#475569";
}

function Toast(props) {
  useEffect(function() {
    var t = setTimeout(props.onDone, 2000);
    return function() { clearTimeout(t); };
  }, [props.onDone]);
  return (
    <div style={{
      position:"fixed", bottom:24, left:"50%", transform:"translateX(-50%)",
      background: props.type === "error" ? "#ef4444" : "#22c55e",
      color:"#fff", padding:"10px 24px", borderRadius:30,
      fontSize:13, fontWeight:600, zIndex:9999,
      boxShadow:"0 4px 20px rgba(0,0,0,0.25)", whiteSpace:"nowrap",
    }}>{props.msg}</div>
  );
}

export default function StockPage(props) {
  var [accounts, setAccounts] = useState([]);
  var [stocks, setStocks] = useState([]);
  var [selectedAccountId, setSelectedAccountId] = useState("all");
  var [loading, setLoading] = useState(true);
  var [toast, setToast] = useState(null);
  var [showAccountModal, setShowAccountModal] = useState(false);
  var [showStockModal, setShowStockModal] = useState(false);
  var [editStock, setEditStock] = useState(null);
  var [editAccount, setEditAccount] = useState(null);
  var [kisAppKey, setKisAppKey] = useState(localStorage.getItem("kis_app_key") || "");
  var [kisAppSecret, setKisAppSecret] = useState(localStorage.getItem("kis_app_secret") || "");
  var [showKisModal, setShowKisModal] = useState(false);
  var [updating, setUpdating] = useState(false);
  var [deleteConfirm, setDeleteConfirm] = useState(null);

  function showToast(msg, type) { setToast({ msg, type: type || "success" }); }

  async function loadData() {
    setLoading(true);
    try {
      var accs = await apiGet("accounts", "select=*");
      var stks = await apiGet("stocks", "select=*");
      setAccounts(accs);
      setStocks(stks);
    } catch(e) { showToast("로드 실패: " + e.message, "error"); }
    setLoading(false);
  }

  useEffect(function() { loadData(); }, []);

  var filteredStocks = selectedAccountId === "all"
    ? stocks
    : stocks.filter(function(s) { return s.account_id === parseInt(selectedAccountId); });

  var selectedAccount = accounts.find(function(a) { return a.id === parseInt(selectedAccountId); });

  function calcBuyAmount(s) { return (s.quantity || 0) * (s.avg_price || 0); }
  function calcEvalAmount(s) { return (s.quantity || 0) * (s.current_price || 0); }
  function calcProfit(s) { return calcEvalAmount(s) - calcBuyAmount(s); }
  function calcRate(s) {
    var buy = calcBuyAmount(s);
    if (!buy) return 0;
    return (calcProfit(s) / buy) * 100;
  }

  var totalBuy = filteredStocks.reduce(function(s, r) { return s + calcBuyAmount(r); }, 0);
  var totalEval = filteredStocks.reduce(function(s, r) { return s + calcEvalAmount(r); }, 0);
  var totalProfit = totalEval - totalBuy;
  var totalRate = totalBuy > 0 ? (totalProfit / totalBuy) * 100 : 0;
  var totalCash = selectedAccountId === "all"
    ? accounts.reduce(function(s, a) { return s + (a.cash || 0); }, 0)
    : (selectedAccount ? selectedAccount.cash || 0 : 0);

  async function updateAllPrices() {
    if (!kisAppKey || !kisAppSecret) { setShowKisModal(true); return; }
    setUpdating(true);
    try {
      var stockCodes = filteredStocks.map(function(s) { return s.stock_code; });
      if (stockCodes.length === 0) { showToast("종목이 없습니다.", "error"); setUpdating(false); return; }
      var prices = await getPricesFromEdgeFunction(stockCodes, kisAppKey, kisAppSecret);
      var updated = 0;
      for (var i = 0; i < filteredStocks.length; i++) {
        var s = filteredStocks[i];
        var price = prices[s.stock_code];
        if (price && price > 0) {
          await apiUpdate("stocks", s.id, { current_price: price, updated_at: new Date().toISOString() });
          updated++;
        }
      }
      showToast(updated + "개 종목 현재가 업데이트 완료!");
      loadData();
    } catch(e) { showToast("업데이트 실패: " + e.message, "error"); }
    setUpdating(false);
  }

  async function saveAccount(form) {
    try {
      if (editAccount) { await apiUpdate("accounts", editAccount.id, form); showToast("계좌 수정 완료!"); }
      else { await apiInsert("accounts", form); showToast("계좌 추가 완료!"); }
      setShowAccountModal(false); setEditAccount(null); loadData();
    } catch(e) { showToast("저장 실패: " + e.message, "error"); }
  }

  async function saveStock(form) {
    try {
      if (editStock) {
        await apiUpdate("stocks", editStock.id, form); showToast("종목 수정 완료!");
      } else {
        var existing = stocks.find(function(s) {
          return s.account_id === form.account_id && s.stock_code === form.stock_code;
        });
        if (existing) { await apiUpdate("stocks", existing.id, form); showToast("종목 업데이트 완료!"); }
        else { await apiInsert("stocks", form); showToast("종목 추가 완료!"); }
      }
      setShowStockModal(false); setEditStock(null); loadData();
    } catch(e) { showToast("저장 실패: " + e.message, "error"); }
  }

  async function handleDelete() {
    try {
      await apiDelete(deleteConfirm.table, deleteConfirm.id);
      showToast("삭제 완료!"); setDeleteConfirm(null); loadData();
    } catch(e) { showToast("삭제 실패: " + e.message, "error"); }
  }

  var accountGroups = accounts.map(function(acc) {
    var accStocks = stocks.filter(function(s) { return s.account_id === acc.id; });
    var accBuy = accStocks.reduce(function(s, r) { return s + calcBuyAmount(r); }, 0);
    var accEval = accStocks.reduce(function(s, r) { return s + calcEvalAmount(r); }, 0);
    var accProfit = accEval - accBuy;
    var accRate = accBuy > 0 ? (accProfit / accBuy) * 100 : 0;
    return { account: acc, stocks: accStocks, buy: accBuy, eval: accEval, profit: accProfit, rate: accRate };
  });

  return (
    <div style={{ minHeight:"100vh", background:"#ffffff", fontFamily:"'Noto Sans KR','Apple SD Gothic Neo',sans-serif" }}>
      <style>{"*{box-sizing:border-box;} tr:hover{background:#eff6ff !important;}"}</style>

      {/* 헤더 */}
      <div style={{ background:"linear-gradient(135deg,#1e3a8a,#2563eb)", padding:"14px 16px", boxShadow:"0 2px 12px rgba(37,99,235,0.4)" }}>
        <div style={{ maxWidth:1200, margin:"0 auto" }}>
          <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:10 }}>
            <span style={{ fontSize:20, fontWeight:900, color:"#fff" }}>주식 현황</span>
            <div style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap" }}>
              <select value={selectedAccountId}
                onChange={function(e){ setSelectedAccountId(e.target.value); }}
                style={{ padding:"6px 10px", borderRadius:8, border:"1px solid rgba(255,255,255,0.3)", background:"rgba(255,255,255,0.15)", color:"#fff", fontSize:13, fontWeight:600, cursor:"pointer", outline:"none" }}>
                {accounts.map(function(a) {
                  return <option key={a.id} value={a.id} style={{ background:"#1e3a8a", color:"#fff" }}>{a.account_name} ({a.account_no})</option>;
                })}
              </select>
              <button onClick={function(){ setSelectedAccountId("all"); }}
                style={{ padding:"6px 14px", borderRadius:8, border:"1px solid rgba(255,255,255,0.3)", background: selectedAccountId==="all" ? "rgba(255,255,255,0.3)" : "rgba(255,255,255,0.1)", color:"#fff", fontSize:13, fontWeight:600, cursor:"pointer" }}>
                전체
              </button>
              <button onClick={updateAllPrices} disabled={updating}
                style={{ padding:"6px 14px", borderRadius:8, border:"none", background: updating ? "#94a3b8" : "#16a34a", color:"#fff", fontSize:13, fontWeight:600, cursor: updating ? "not-allowed" : "pointer" }}>
                {updating ? "갱신중..." : "현재가 갱신"}
              </button>
              <button onClick={function(){ setEditAccount(null); setShowAccountModal(true); }}
                style={{ padding:"6px 14px", borderRadius:8, border:"1px solid rgba(255,255,255,0.3)", background:"rgba(255,255,255,0.1)", color:"#fff", fontSize:13, fontWeight:600, cursor:"pointer" }}>
                + 계좌
              </button>
              <button onClick={function(){ setEditStock(null); setShowStockModal(true); }}
                style={{ padding:"6px 14px", borderRadius:8, border:"none", background:"rgba(255,255,255,0.25)", color:"#fff", fontSize:13, fontWeight:600, cursor:"pointer" }}>
                + 종목
              </button>
              <button onClick={props.onLogout}
                style={{ padding:"6px 14px", borderRadius:8, border:"1px solid rgba(255,255,255,0.3)", background:"rgba(255,255,255,0.1)", color:"#fff", fontSize:13, fontWeight:600, cursor:"pointer" }}>
                로그아웃
              </button>
            </div>
          </div>
          <div style={{ display:"flex", gap:20, fontSize:13 }}>
            <span style={{ color:"#bfdbfe" }}>총평가액 <b style={{ color:"#fff", fontSize:15 }}>{formatNum(totalEval)}원</b></span>
            <span style={{ color:"#bfdbfe" }}>총매입액 <b style={{ color:"#e2e8f0" }}>{formatNum(totalBuy)}원</b></span>
            <span style={{ color:"#bfdbfe" }}>총손익 <b style={{ color: totalProfit >= 0 ? "#fca5a5" : "#93c5fd" }}>{(totalProfit >= 0 ? "+" : "") + formatNum(totalProfit)}원</b></span>
            <span style={{ color:"#bfdbfe" }}>수익률 <b style={{ color: totalProfit >= 0 ? "#fca5a5" : "#93c5fd" }}>{formatRate(totalRate)}</b></span>
            <span style={{ color:"#bfdbfe" }}>보유현금 <b style={{ color:"#fbbf24" }}>{formatNum(totalCash)}원</b></span>
          </div>
        </div>
      </div>

      {/* 본문 */}
      <div style={{ maxWidth:1200, margin:"16px auto", padding:"0 12px" }}>
        {loading ? (
          <div style={{ textAlign:"center", padding:"80px 0", color:"#94a3b8" }}>데이터를 불러오는 중...</div>
        ) : selectedAccountId === "all" ? (
          <div>
            {accountGroups.map(function(group) {
              if (group.stocks.length === 0) return null;
              return (
                <div key={group.account.id} style={{ background:"#fff", borderRadius:12, marginBottom:16, overflow:"hidden", boxShadow:"0 2px 16px rgba(0,0,0,0.08)" }}>
                  <div style={{ background:"#cbd5e1", padding:"12px 16px", display:"flex", alignItems:"center", justifyContent:"space-between" }}>
                    <div style={{ display:"flex", alignItems:"center", gap:12 }}>
                      <span style={{ fontSize:14, fontWeight:800, color:"#1e293b" }}>{group.account.account_name}</span>
                      <span style={{ fontSize:12, color:"#64748b" }}>{group.account.account_no}</span>
                      <span style={{ fontSize:12, color:"#d97706", fontWeight:600 }}>현금 {formatNum(group.account.cash)}원</span>
                    </div>
                    <div style={{ display:"flex", gap:16, fontSize:12 }}>
                      <span style={{ color:"#475569" }}>평가 <b style={{ color:"#1e293b" }}>{formatNum(group.eval)}</b></span>
                      <span style={{ color:"#475569" }}>손익 <b style={{ color: group.profit >= 0 ? "#dc2626" : "#2563eb" }}>{(group.profit >= 0 ? "+" : "") + formatNum(group.profit)}</b></span>
                      <span style={{ color:"#475569" }}>수익률 <b style={{ color: group.rate >= 0 ? "#dc2626" : "#2563eb" }}>{formatRate(group.rate)}</b></span>
                    </div>
                  </div>
                  {renderStockTable(group.stocks)}
                </div>
              );
            })}
            <div style={{ background:"#1e3a8a", borderRadius:12, padding:"14px 16px", display:"flex", gap:24, fontSize:13, boxShadow:"0 2px 16px rgba(0,0,0,0.08)" }}>
              <span style={{ color:"#bfdbfe", fontWeight:700 }}>전체 합계</span>
              <span style={{ color:"#bfdbfe" }}>총평가액 <b style={{ color:"#fff", fontSize:15 }}>{formatNum(totalEval)}원</b></span>
              <span style={{ color:"#bfdbfe" }}>총매입액 <b style={{ color:"#e2e8f0" }}>{formatNum(totalBuy)}원</b></span>
              <span style={{ color:"#bfdbfe" }}>총손익 <b style={{ color: totalProfit >= 0 ? "#fca5a5" : "#93c5fd" }}>{(totalProfit >= 0 ? "+" : "") + formatNum(totalProfit)}원</b></span>
              <span style={{ color:"#bfdbfe" }}>수익률 <b style={{ color: totalRate >= 0 ? "#fca5a5" : "#93c5fd" }}>{formatRate(totalRate)}</b></span>
              <span style={{ color:"#bfdbfe" }}>총현금 <b style={{ color:"#fbbf24" }}>{formatNum(totalCash)}원</b></span>
            </div>
          </div>
        ) : (
          <div style={{ background:"#fff", borderRadius:12, overflow:"hidden", boxShadow:"0 2px 16px rgba(0,0,0,0.08)" }}>
            {selectedAccount && (
              <div style={{ background:"#cbd5e1", padding:"12px 16px", display:"flex", alignItems:"center", justifyContent:"space-between" }}>
                <div style={{ display:"flex", alignItems:"center", gap:12 }}>
                  <span style={{ fontSize:14, fontWeight:800, color:"#1e293b" }}>{selectedAccount.account_name}</span>
                  <span style={{ fontSize:12, color:"#64748b" }}>{selectedAccount.account_no}</span>
                  <span style={{ fontSize:12, color:"#d97706", fontWeight:600 }}>보유현금 {formatNum(selectedAccount.cash)}원</span>
                </div>
                <div style={{ display:"flex", gap:8 }}>
                  <button onClick={function(){ setEditAccount(selectedAccount); setShowAccountModal(true); }}
                    style={{ padding:"4px 10px", borderRadius:6, border:"1px solid #cbd5e1", background:"#fff", color:"#475569", fontSize:11, cursor:"pointer" }}>
                    계좌수정
                  </button>
                  <button onClick={function(){ setDeleteConfirm({ table:"accounts", id:selectedAccount.id, name:selectedAccount.account_name }); }}
                    style={{ padding:"4px 10px", borderRadius:6, border:"none", background:"#fef2f2", color:"#ef4444", fontSize:11, cursor:"pointer" }}>
                    계좌삭제
                  </button>
                </div>
              </div>
            )}
            {renderStockTable(filteredStocks)}
          </div>
        )}
      </div>

      {showAccountModal && <AccountModal account={editAccount} onSave={saveAccount} onClose={function(){ setShowAccountModal(false); setEditAccount(null); }} />}
      {showStockModal && <StockModal stock={editStock} accounts={accounts} defaultAccountId={selectedAccountId !== "all" ? parseInt(selectedAccountId) : null} onSave={saveStock} onClose={function(){ setShowStockModal(false); setEditStock(null); }} />}
      {showKisModal && <KisModal appKey={kisAppKey} appSecret={kisAppSecret}
        onSave={function(key, secret){
          setKisAppKey(key); setKisAppSecret(secret);
          localStorage.setItem("kis_app_key", key);
          localStorage.setItem("kis_app_secret", secret);
          setShowKisModal(false);
        }}
        onClose={function(){ setShowKisModal(false); }} />}

      {deleteConfirm && (
        <div style={{ position:"fixed", inset:0, zIndex:200, background:"rgba(0,0,0,0.5)", backdropFilter:"blur(4px)", display:"flex", alignItems:"center", justifyContent:"center" }}>
          <div style={{ background:"#fff", borderRadius:20, padding:"28px 24px", textAlign:"center", maxWidth:300, width:"90%", boxShadow:"0 20px 60px rgba(0,0,0,0.2)" }}>
            <div style={{ fontSize:15, fontWeight:700, color:"#1e293b", marginBottom:8 }}>정말 삭제할까요?</div>
            <div style={{ fontSize:13, color:"#64748b", marginBottom:20 }}>{deleteConfirm.name}</div>
            <div style={{ display:"flex", gap:8 }}>
              <button onClick={function(){ setDeleteConfirm(null); }} style={{ flex:1, padding:"11px 0", borderRadius:10, border:"1.5px solid #e2e8f0", background:"#fff", color:"#64748b", fontWeight:600, cursor:"pointer" }}>취소</button>
              <button onClick={handleDelete} style={{ flex:1, padding:"11px 0", borderRadius:10, border:"none", background:"#ef4444", color:"#fff", fontWeight:700, cursor:"pointer" }}>삭제</button>
            </div>
          </div>
        </div>
      )}

      {toast && <Toast msg={toast.msg} type={toast.type} onDone={function(){ setToast(null); }} />}
    </div>
  );

  function renderStockTable(stockList) {
    if (stockList.length === 0) {
      return <div style={{ textAlign:"center", padding:"40px 0", color:"#94a3b8", fontSize:14 }}>종목이 없습니다. + 종목 버튼으로 추가하세요.</div>;
    }
    var listBuy = stockList.reduce(function(s, r) { return s + calcBuyAmount(r); }, 0);
    var listEval = stockList.reduce(function(s, r) { return s + calcEvalAmount(r); }, 0);
    var listProfit = listEval - listBuy;
    var listRate = listBuy > 0 ? (listProfit / listBuy) * 100 : 0;
    return (
      <div style={{ overflowX:"auto" }}>
        <table style={{ width:"100%", borderCollapse:"collapse", fontSize:13 }}>
          <thead>
            <tr style={{ background:"#f1f5f9" }}>
              {["종목명","종목코드","보유수량","평균단가","매입금액","현재가","평가액","손익","수익률",""].map(function(h, i) {
                var isNum = i >= 2 && i <= 8;
                return <th key={i} style={{ padding:"10px 12px", textAlign: isNum ? "right" : "center", color:"#475569", fontWeight:700, fontSize:12, whiteSpace:"nowrap", borderBottom:"2px solid #e2e8f0" }}>{h}</th>;
              })}
            </tr>
          </thead>
          <tbody>
            {stockList.map(function(s, idx) {
              var buy = calcBuyAmount(s);
              var eval_ = calcEvalAmount(s);
              var profit = calcProfit(s);
              var rate = calcRate(s);
              var isEven = idx % 2 === 0;
              return (
                <tr key={s.id} style={{ background: isEven ? "#fff" : "#f8fafc", borderBottom:"1px solid #e2e8f0", cursor:"pointer" }}>
                  <td style={{ padding:"10px 12px", color:"#1e293b", fontWeight:600, whiteSpace:"nowrap" }}>{s.stock_name}</td>
                  <td style={{ padding:"10px 12px", color:"#64748b", textAlign:"center" }}>{s.stock_code}</td>
                  <td style={{ padding:"10px 12px", color:"#1e293b", textAlign:"right" }}>{formatNum(s.quantity)}</td>
                  <td style={{ padding:"10px 12px", color:"#1e293b", textAlign:"right" }}>{formatNum(s.avg_price)}</td>
                  <td style={{ padding:"10px 12px", color:"#1e293b", textAlign:"right" }}>{formatNum(buy)}</td>
                  <td style={{ padding:"10px 12px", color:"#d97706", textAlign:"right", fontWeight:700 }}>{formatNum(s.current_price)}</td>
                  <td style={{ padding:"10px 12px", color:"#1e293b", textAlign:"right" }}>{formatNum(eval_)}</td>
                  <td style={{ padding:"10px 12px", textAlign:"right", fontWeight:700, color: rateColor(profit) }}>{(profit >= 0 ? "+" : "") + formatNum(profit)}</td>
                  <td style={{ padding:"10px 12px", textAlign:"right", fontWeight:700, color: rateColor(rate) }}>{formatRate(rate)}</td>
                  <td style={{ padding:"10px 8px", textAlign:"center", whiteSpace:"nowrap" }}>
                    <button onClick={function(){ setEditStock(s); setShowStockModal(true); }}
                      style={{ background:"#eff6ff", border:"none", color:"#2563eb", borderRadius:5, padding:"3px 8px", fontSize:11, cursor:"pointer", marginRight:4 }}>수정</button>
                    <button onClick={function(){ setDeleteConfirm({ table:"stocks", id:s.id, name:s.stock_name }); }}
                      style={{ background:"#fef2f2", border:"none", color:"#ef4444", borderRadius:5, padding:"3px 8px", fontSize:11, cursor:"pointer" }}>삭제</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr style={{ background:"#cbd5e1" }}>
              <td colSpan={4} style={{ padding:"10px 12px", color:"#475569", fontWeight:700, fontSize:12 }}>소 계 ({stockList.length}종목)</td>
              <td style={{ padding:"10px 12px", color:"#1e293b", textAlign:"right", fontWeight:700 }}>{formatNum(listBuy)}</td>
              <td></td>
              <td style={{ padding:"10px 12px", color:"#1e293b", textAlign:"right", fontWeight:700 }}>{formatNum(listEval)}</td>
              <td style={{ padding:"10px 12px", textAlign:"right", fontWeight:700, color: listProfit >= 0 ? "#dc2626" : "#2563eb" }}>{(listProfit >= 0 ? "+" : "") + formatNum(listProfit)}</td>
              <td style={{ padding:"10px 12px", textAlign:"right", fontWeight:700, color: listRate >= 0 ? "#dc2626" : "#2563eb" }}>{formatRate(listRate)}</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
      </div>
    );
  }
}

function AccountModal(props) {
  var [form, setForm] = useState({
    account_no: props.account ? props.account.account_no : "",
    account_name: props.account ? props.account.account_name : "",
    cash: props.account ? props.account.cash : 0,
    sort_order: props.account ? props.account.sort_order : 0,
  });
  function set(key, val) { setForm(function(p){ return Object.assign({}, p, { [key]: val }); }); }
  return (
    <div style={{ position:"fixed", inset:0, zIndex:200, background:"rgba(0,0,0,0.5)", backdropFilter:"blur(4px)", display:"flex", alignItems:"center", justifyContent:"center" }}>
      <div style={{ background:"#fff", borderRadius:20, padding:"28px 24px", width:"100%", maxWidth:380, boxShadow:"0 20px 60px rgba(0,0,0,0.2)" }}>
        <div style={{ fontSize:16, fontWeight:800, color:"#1e293b", marginBottom:20 }}>{props.account ? "계좌 수정" : "계좌 추가"}</div>
        {[
          { label:"계좌명", key:"account_name", type:"text", placeholder:"예: 키움증권" },
          { label:"계좌번호", key:"account_no", type:"text", placeholder:"예: 1234-5678" },
          { label:"보유현금", key:"cash", type:"number", placeholder:"0" },
          { label:"정렬순서", key:"sort_order", type:"number", placeholder:"0" },
        ].map(function(f) {
          return (
            <div key={f.key} style={{ marginBottom:14 }}>
              <div style={{ fontSize:12, fontWeight:600, color:"#475569", marginBottom:4 }}>{f.label}</div>
              <input type={f.type} value={form[f.key]} placeholder={f.placeholder}
                onChange={function(e){ set(f.key, f.type==="number" ? parseInt(e.target.value)||0 : e.target.value); }}
                style={{ width:"100%", padding:"10px 12px", borderRadius:8, border:"1.5px solid #e2e8f0", background:"#fff", color:"#1e293b", fontSize:13, outline:"none", boxSizing:"border-box" }}/>
            </div>
          );
        })}
        <div style={{ display:"flex", gap:8, marginTop:20 }}>
          <button onClick={props.onClose} style={{ flex:1, padding:"11px 0", borderRadius:10, border:"1.5px solid #e2e8f0", background:"#fff", color:"#64748b", fontWeight:600, cursor:"pointer" }}>취소</button>
          <button onClick={function(){ props.onSave(form); }} style={{ flex:1, padding:"11px 0", borderRadius:10, border:"none", background:"#2563eb", color:"#fff", fontWeight:700, cursor:"pointer" }}>저장</button>
        </div>
      </div>
    </div>
  );
}

function StockModal(props) {
  var [form, setForm] = useState({
    account_id: props.stock ? props.stock.account_id : (props.defaultAccountId || (props.accounts[0] ? props.accounts[0].id : null)),
    stock_name: props.stock ? props.stock.stock_name : "",
    stock_code: props.stock ? props.stock.stock_code : "",
    quantity: props.stock ? props.stock.quantity : 0,
    avg_price: props.stock ? props.stock.avg_price : 0,
    current_price: props.stock ? props.stock.current_price : 0,
  });
  function set(key, val) { setForm(function(p){ return Object.assign({}, p, { [key]: val }); }); }
  var buyAmount = (form.quantity || 0) * (form.avg_price || 0);
  return (
    <div style={{ position:"fixed", inset:0, zIndex:200, background:"rgba(0,0,0,0.5)", backdropFilter:"blur(4px)", display:"flex", alignItems:"center", justifyContent:"center" }}>
      <div style={{ background:"#fff", borderRadius:20, padding:"28px 24px", width:"100%", maxWidth:400, boxShadow:"0 20px 60px rgba(0,0,0,0.2)" }}>
        <div style={{ fontSize:16, fontWeight:800, color:"#1e293b", marginBottom:20 }}>{props.stock ? "종목 수정" : "종목 추가"}</div>
        <div style={{ marginBottom:14 }}>
          <div style={{ fontSize:12, fontWeight:600, color:"#475569", marginBottom:4 }}>계좌</div>
          <select value={form.account_id || ""}
            onChange={function(e){ set("account_id", parseInt(e.target.value)); }}
            style={{ width:"100%", padding:"10px 12px", borderRadius:8, border:"1.5px solid #e2e8f0", background:"#fff", color:"#1e293b", fontSize:13, outline:"none", boxSizing:"border-box" }}>
            {props.accounts.map(function(a) {
              return <option key={a.id} value={a.id}>{a.account_name} ({a.account_no})</option>;
            })}
          </select>
        </div>
        {[
          { label:"종목명", key:"stock_name", type:"text", placeholder:"예: 삼성전자" },
          { label:"종목코드", key:"stock_code", type:"text", placeholder:"예: 005930" },
          { label:"보유수량", key:"quantity", type:"number", placeholder:"0" },
          { label:"평균단가", key:"avg_price", type:"number", placeholder:"0" },
          { label:"현재가", key:"current_price", type:"number", placeholder:"0" },
        ].map(function(f) {
          return (
            <div key={f.key} style={{ marginBottom:14 }}>
              <div style={{ fontSize:12, fontWeight:600, color:"#475569", marginBottom:4 }}>{f.label}</div>
              <input type={f.type} value={form[f.key]} placeholder={f.placeholder}
                onChange={function(e){ set(f.key, f.type==="number" ? parseInt(e.target.value)||0 : e.target.value); }}
                style={{ width:"100%", padding:"10px 12px", borderRadius:8, border:"1.5px solid #e2e8f0", background:"#fff", color:"#1e293b", fontSize:13, outline:"none", boxSizing:"border-box" }}/>
            </div>
          );
        })}
        <div style={{ background:"#f8fafc", borderRadius:8, padding:"10px 12px", marginBottom:16, fontSize:12, color:"#475569" }}>
          매입금액: <b style={{ color:"#1e293b" }}>{Number(buyAmount).toLocaleString("ko-KR")}원</b>
        </div>
        <div style={{ display:"flex", gap:8 }}>
          <button onClick={props.onClose} style={{ flex:1, padding:"11px 0", borderRadius:10, border:"1.5px solid #e2e8f0", background:"#fff", color:"#64748b", fontWeight:600, cursor:"pointer" }}>취소</button>
          <button onClick={function(){ props.onSave(form); }} style={{ flex:1, padding:"11px 0", borderRadius:10, border:"none", background:"#2563eb", color:"#fff", fontWeight:700, cursor:"pointer" }}>저장</button>
        </div>
      </div>
    </div>
  );
}

function KisModal(props) {
  var [key, setKey] = useState(props.appKey || "");
  var [secret, setSecret] = useState(props.appSecret || "");
  return (
    <div style={{ position:"fixed", inset:0, zIndex:200, background:"rgba(0,0,0,0.5)", backdropFilter:"blur(4px)", display:"flex", alignItems:"center", justifyContent:"center" }}>
      <div style={{ background:"#fff", borderRadius:20, padding:"28px 24px", width:"100%", maxWidth:400, boxShadow:"0 20px 60px rgba(0,0,0,0.2)" }}>
        <div style={{ fontSize:16, fontWeight:800, color:"#1e293b", marginBottom:8 }}>한국투자증권 API 설정</div>
        <div style={{ fontSize:12, color:"#64748b", marginBottom:20 }}>apiportal.koreainvestment.com 에서 발급받은 키를 입력하세요</div>
        <div style={{ marginBottom:14 }}>
          <div style={{ fontSize:12, fontWeight:600, color:"#475569", marginBottom:4 }}>APP KEY</div>
          <input type="text" value={key} placeholder="APP KEY 입력"
            onChange={function(e){ setKey(e.target.value); }}
            style={{ width:"100%", padding:"10px 12px", borderRadius:8, border:"1.5px solid #e2e8f0", background:"#fff", color:"#1e293b", fontSize:13, outline:"none", boxSizing:"border-box" }}/>
        </div>
        <div style={{ marginBottom:20 }}>
          <div style={{ fontSize:12, fontWeight:600, color:"#475569", marginBottom:4 }}>APP SECRET</div>
          <input type="password" value={secret} placeholder="APP SECRET 입력"
            onChange={function(e){ setSecret(e.target.value); }}
            style={{ width:"100%", padding:"10px 12px", borderRadius:8, border:"1.5px solid #e2e8f0", background:"#fff", color:"#1e293b", fontSize:13, outline:"none", boxSizing:"border-box" }}/>
        </div>
        <div style={{ display:"flex", gap:8 }}>
          <button onClick={props.onClose} style={{ flex:1, padding:"11px 0", borderRadius:10, border:"1.5px solid #e2e8f0", background:"#fff", color:"#64748b", fontWeight:600, cursor:"pointer" }}>취소</button>
          <button onClick={function(){ props.onSave(key, secret); }} style={{ flex:1, padding:"11px 0", borderRadius:10, border:"none", background:"#16a34a", color:"#fff", fontWeight:700, cursor:"pointer" }}>저장 후 갱신</button>
        </div>
      </div>
    </div>
  );
}
