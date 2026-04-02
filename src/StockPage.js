import { useState, useEffect } from "react";

const SUPABASE_URL = "https://ffzynpmrewubjvkytgsw.supabase.co";
const SUPABASE_KEY = "sb_publishable_h0chPLTKLFZsMVsMn755Cw_5d5scRoW";

/*const headers = {
  "Content-Type": "application/json",
  "apikey": SUPABASE_KEY,
  "Authorization": "Bearer " + SUPABASE_KEY,
  "Prefer": "return=representation",
};
*/

const headers = {
  "Content-Type": "application/json",
  "Authorization": "Bearer " + SUPABASE_KEY,
  "apikey": SUPABASE_KEY,
};

// API 함수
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

// Supabase Edge Function 으로 현재가 일괄 조회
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
  return data.prices || data; // { "005930": 75000, "035720": 45000, ... }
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

  //var [kisAppKey, setKisAppKey] = useState("");
  //var [kisAppSecret, setKisAppSecret] = useState("");

  var [kisAppKey, setKisAppKey] = useState(
    localStorage.getItem("kis_app_key") || ""
  );
  var [kisAppSecret, setKisAppSecret] = useState(
    localStorage.getItem("kis_app_secret") || ""
  );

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

  // 현재 선택된 계좌의 주식 목록
  var filteredStocks = selectedAccountId === "all"
    ? stocks
    : stocks.filter(function(s) { return s.account_id === parseInt(selectedAccountId); });

  // 선택된 계좌 정보
  var selectedAccount = accounts.find(function(a) { return a.id === parseInt(selectedAccountId); });

  // 계산 함수
  function calcBuyAmount(s) { return (s.quantity || 0) * (s.avg_price || 0); }
  function calcEvalAmount(s) { return (s.quantity || 0) * (s.current_price || 0); }
  function calcProfit(s) { return calcEvalAmount(s) - calcBuyAmount(s); }
  function calcRate(s) {
    var buy = calcBuyAmount(s);
    if (!buy) return 0;
    return (calcProfit(s) / buy) * 100;
  }

  // 전체 합계
  var totalBuy = filteredStocks.reduce(function(s, r) { return s + calcBuyAmount(r); }, 0);
  var totalEval = filteredStocks.reduce(function(s, r) { return s + calcEvalAmount(r); }, 0);
  var totalProfit = totalEval - totalBuy;
  var totalRate = totalBuy > 0 ? (totalProfit / totalBuy) * 100 : 0;
  var totalCash = selectedAccountId === "all"
    ? accounts.reduce(function(s, a) { return s + (a.cash || 0); }, 0)
    : (selectedAccount ? selectedAccount.cash || 0 : 0);

  // 현재가 일괄 업데이트 (Edge Function 사용)
  async function updateAllPrices() {
    if (!kisAppKey || !kisAppSecret) {
      setShowKisModal(true);
      return;
    }
    setUpdating(true);
    try {
      // 전체 종목 코드 목록
      var stockCodes = filteredStocks.map(function(s) { return s.stock_code; });
      if (stockCodes.length === 0) {
        showToast("종목이 없습니다.", "error");
        setUpdating(false);
        return;
      }

      // Edge Function 으로 현재가 일괄 조회
      var prices = await getPricesFromEdgeFunction(stockCodes, kisAppKey, kisAppSecret);
      //console.log("Edge Function 응답:", JSON.stringify(prices));
      
      // DB 업데이트
      var updated = 0;
      for (var i = 0; i < filteredStocks.length; i++) {
        var s = filteredStocks[i];
        var price = prices[s.stock_code];
        if (price && price > 0) {
          await apiUpdate("stocks", s.id, {
            current_price: price,
            updated_at: new Date().toISOString()
          });
          updated++;
        }
      }
      showToast(updated + "개 종목 현재가 업데이트 완료!");
      loadData();
    } catch(e) { 
      console.log("상세 오류:", e.message, e.stack);
      showToast("업데이트 실패: " + e.message, "error"); 
      }
    setUpdating(false);
  }

  // 계좌 저장
  async function saveAccount(form) {
    try {
      if (editAccount) {
        await apiUpdate("accounts", editAccount.id, form);
        showToast("계좌 수정 완료!");
      } else {
        await apiInsert("accounts", form);
        showToast("계좌 추가 완료!");
      }
      setShowAccountModal(false);
      setEditAccount(null);
      loadData();
    } catch(e) { showToast("저장 실패: " + e.message, "error"); }
  }

  // 종목 저장
  async function saveStock(form) {
    try {
      if (editStock) {
        await apiUpdate("stocks", editStock.id, form);
        showToast("종목 수정 완료!");
      } else {
        await apiInsert("stocks", form);
        showToast("종목 추가 완료!");
      }
      setShowStockModal(false);
      setEditStock(null);
      loadData();
    } catch(e) { showToast("저장 실패: " + e.message, "error"); }
  }

  // 삭제
  async function handleDelete() {
    try {
      await apiDelete(deleteConfirm.table, deleteConfirm.id);
      showToast("삭제 완료!");
      setDeleteConfirm(null);
      loadData();
    } catch(e) { showToast("삭제 실패: " + e.message, "error"); }
  }

  // 전체 보기일 때 계좌별 그룹
  var accountGroups = accounts.map(function(acc) {
    var accStocks = stocks.filter(function(s) { return s.account_id === acc.id; });
    var accBuy = accStocks.reduce(function(s, r) { return s + calcBuyAmount(r); }, 0);
    var accEval = accStocks.reduce(function(s, r) { return s + calcEvalAmount(r); }, 0);
    var accProfit = accEval - accBuy;
    var accRate = accBuy > 0 ? (accProfit / accBuy) * 100 : 0;
    return { account: acc, stocks: accStocks, buy: accBuy, eval: accEval, profit: accProfit, rate: accRate };
  });

  return (
    <div style={{ minHeight:"100vh", background:"#0f172a", fontFamily:"'Noto Sans KR','Apple SD Gothic Neo',sans-serif" }}>
      <style>{"*{box-sizing:border-box;}"}</style>

      {/* 헤더 */}
      <div style={{ background:"linear-gradient(135deg,#0f172a,#1e3a8a)", borderBottom:"1px solid rgba(255,255,255,0.1)", padding:"14px 16px" }}>
        <div style={{ maxWidth:1200, margin:"0 auto" }}>
          {/* 1행 */}
          <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:10 }}>
            <span style={{ fontSize:20, fontWeight:900, color:"#fff" }}>주식 현황</span>
            <div style={{ display:"flex", alignItems:"center", gap:8 }}>
              {/* 계좌 선택 콤보박스 */}
              <select value={selectedAccountId}
                onChange={function(e){ setSelectedAccountId(e.target.value); }}
                style={{ padding:"6px 10px", borderRadius:8, border:"1px solid rgba(255,255,255,0.3)", background:"rgba(255,255,255,0.1)", color:"#fff", fontSize:13, fontWeight:600, cursor:"pointer", outline:"none" }}>
                {accounts.map(function(a) {
                  return <option key={a.id} value={a.id} style={{ background:"#1e293b", color:"#fff" }}>{a.account_name} ({a.account_no})</option>;
                })}
              </select>
              {/* 전체 버튼 */}
              <button onClick={function(){ setSelectedAccountId("all"); }}
                style={{ padding:"6px 14px", borderRadius:8, border:"1px solid rgba(255,255,255,0.3)", background: selectedAccountId==="all" ? "#2563eb" : "rgba(255,255,255,0.1)", color:"#fff", fontSize:13, fontWeight:600, cursor:"pointer" }}>
                전체
              </button>
              {/* 현재가 갱신 */}
              <button onClick={updateAllPrices} disabled={updating}
                style={{ padding:"6px 14px", borderRadius:8, border:"none", background: updating ? "#94a3b8" : "#16a34a", color:"#fff", fontSize:13, fontWeight:600, cursor: updating ? "not-allowed" : "pointer" }}>
                {updating ? "갱신중..." : "현재가 갱신"}
              </button>
              {/* 계좌 관리 */}
              <button onClick={function(){ setEditAccount(null); setShowAccountModal(true); }}
                style={{ padding:"6px 14px", borderRadius:8, border:"1px solid rgba(255,255,255,0.3)", background:"rgba(255,255,255,0.1)", color:"#fff", fontSize:13, fontWeight:600, cursor:"pointer" }}>
                + 계좌
              </button>
              {/* 종목 추가 */}
              <button onClick={function(){ setEditStock(null); setShowStockModal(true); }}
                style={{ padding:"6px 14px", borderRadius:8, border:"none", background:"#2563eb", color:"#fff", fontSize:13, fontWeight:600, cursor:"pointer" }}>
                + 종목
              </button>
              {/* 로그아웃 */}
              <button onClick={props.onLogout}
                style={{ padding:"6px 14px", borderRadius:8, border:"1px solid rgba(255,255,255,0.3)", background:"rgba(255,255,255,0.1)", color:"#fff", fontSize:13, fontWeight:600, cursor:"pointer" }}>
                로그아웃
              </button>
            </div>
          </div>

          {/* 2행 - 요약 */}
          <div style={{ display:"flex", gap:20, fontSize:13 }}>
            <span style={{ color:"#94a3b8" }}>총평가액 <b style={{ color:"#fff", fontSize:15 }}>{formatNum(totalEval)}원</b></span>
            <span style={{ color:"#94a3b8" }}>총매입액 <b style={{ color:"#e2e8f0" }}>{formatNum(totalBuy)}원</b></span>
            <span style={{ color:"#94a3b8" }}>총손익 <b style={{ color: rateColor(totalProfit) }}>{(totalProfit >= 0 ? "+" : "") + formatNum(totalProfit)}원</b></span>
            <span style={{ color:"#94a3b8" }}>수익률 <b style={{ color: rateColor(totalRate) }}>{formatRate(totalRate)}</b></span>
            <span style={{ color:"#94a3b8" }}>보유현금 <b style={{ color:"#fbbf24" }}>{formatNum(totalCash)}원</b></span>
          </div>
        </div>
      </div>

      {/* 본문 */}
      <div style={{ maxWidth:1200, margin:"16px auto", padding:"0 12px" }}>
        {loading ? (
          <div style={{ textAlign:"center", padding:"80px 0", color:"#94a3b8" }}>데이터를 불러오는 중...</div>
        ) : selectedAccountId === "all" ? (

          // 전체 보기 - 계좌별 그룹
          <div>
            {accountGroups.map(function(group) {
              if (group.stocks.length === 0) return null;
              return (
                <div key={group.account.id} style={{ background:"#1e293b", borderRadius:12, marginBottom:16, overflow:"hidden" }}>
                  {/* 계좌 헤더 */}
                  <div style={{ background:"#0f172a", padding:"12px 16px", display:"flex", alignItems:"center", justifyContent:"space-between" }}>
                    <div style={{ display:"flex", alignItems:"center", gap:12 }}>
                      <span style={{ fontSize:14, fontWeight:800, color:"#fff" }}>{group.account.account_name}</span>
                      <span style={{ fontSize:12, color:"#94a3b8" }}>{group.account.account_no}</span>
                      <span style={{ fontSize:12, color:"#fbbf24" }}>현금 {formatNum(group.account.cash)}원</span>
                    </div>
                    <div style={{ display:"flex", gap:16, fontSize:12 }}>
                      <span style={{ color:"#94a3b8" }}>평가 <b style={{ color:"#fff" }}>{formatNum(group.eval)}</b></span>
                      <span style={{ color:"#94a3b8" }}>손익 <b style={{ color: rateColor(group.profit) }}>{(group.profit >= 0 ? "+" : "") + formatNum(group.profit)}</b></span>
                      <span style={{ color:"#94a3b8" }}>수익률 <b style={{ color: rateColor(group.rate) }}>{formatRate(group.rate)}</b></span>
                    </div>
                  </div>
                  {/* 종목 테이블 */}
                  {renderStockTable(group.stocks)}
                </div>
              );
            })}
            {/* 전체 합계 */}
            <div style={{ background:"#1e3a8a", borderRadius:12, padding:"14px 16px", display:"flex", gap:24, fontSize:13 }}>
              <span style={{ color:"#bfdbfe", fontWeight:700 }}>전체 합계</span>
              <span style={{ color:"#bfdbfe" }}>총평가액 <b style={{ color:"#fff", fontSize:15 }}>{formatNum(totalEval)}원</b></span>
              <span style={{ color:"#bfdbfe" }}>총매입액 <b style={{ color:"#e2e8f0" }}>{formatNum(totalBuy)}원</b></span>
              <span style={{ color:"#bfdbfe" }}>총손익 <b style={{ color: rateColor(totalProfit) }}>{(totalProfit >= 0 ? "+" : "") + formatNum(totalProfit)}원</b></span>
              <span style={{ color:"#bfdbfe" }}>수익률 <b style={{ color: rateColor(totalRate) }}>{formatRate(totalRate)}</b></span>
              <span style={{ color:"#bfdbfe" }}>총현금 <b style={{ color:"#fbbf24" }}>{formatNum(totalCash)}원</b></span>
            </div>
          </div>

        ) : (

          // 계좌별 보기
          <div style={{ background:"#1e293b", borderRadius:12, overflow:"hidden" }}>
            {/* 계좌 정보 헤더 */}
            {selectedAccount && (
              <div style={{ background:"#0f172a", padding:"12px 16px", display:"flex", alignItems:"center", justifyContent:"space-between" }}>
                <div style={{ display:"flex", alignItems:"center", gap:12 }}>
                  <span style={{ fontSize:14, fontWeight:800, color:"#fff" }}>{selectedAccount.account_name}</span>
                  <span style={{ fontSize:12, color:"#94a3b8" }}>{selectedAccount.account_no}</span>
                  <span style={{ fontSize:12, color:"#fbbf24" }}>보유현금 {formatNum(selectedAccount.cash)}원</span>
                </div>
                <div style={{ display:"flex", gap:8 }}>
                  <button onClick={function(){ setEditAccount(selectedAccount); setShowAccountModal(true); }}
                    style={{ padding:"4px 10px", borderRadius:6, border:"1px solid rgba(255,255,255,0.2)", background:"transparent", color:"#94a3b8", fontSize:11, cursor:"pointer" }}>
                    계좌수정
                  </button>
                  <button onClick={function(){ setDeleteConfirm({ table:"accounts", id:selectedAccount.id, name:selectedAccount.account_name }); }}
                    style={{ padding:"4px 10px", borderRadius:6, border:"none", background:"#ef444420", color:"#ef4444", fontSize:11, cursor:"pointer" }}>
                    계좌삭제
                  </button>
                </div>
              </div>
            )}
            {renderStockTable(filteredStocks)}
          </div>
        )}
      </div>

      {/* 계좌 추가/수정 모달 */}
      {showAccountModal && (
        <AccountModal
          account={editAccount}
          onSave={saveAccount}
          onClose={function(){ setShowAccountModal(false); setEditAccount(null); }}
        />
      )}

      {/* 종목 추가/수정 모달 */}
      {showStockModal && (
        <StockModal
          stock={editStock}
          accounts={accounts}
          defaultAccountId={selectedAccountId !== "all" ? parseInt(selectedAccountId) : null}
          onSave={saveStock}
          onClose={function(){ setShowStockModal(false); setEditStock(null); }}
        />
      )}

      {/* KIS API 키 입력 모달 */}
      {showKisModal && (
        <KisModal
          appKey={kisAppKey}
          appSecret={kisAppSecret}
          //onSave={function(key, secret){ setKisAppKey(key); setKisAppSecret(secret); setShowKisModal(false); }}
          onSave={function(key, secret){
            setKisAppKey(key);
            setKisAppSecret(secret);
            localStorage.setItem("kis_app_key", key);
            localStorage.setItem("kis_app_secret", secret);
            setShowKisModal(false);
          }}
          onClose={function(){ setShowKisModal(false); }}
        />
      )}

      {/* 삭제 확인 */}
      {deleteConfirm && (
        <div style={{ position:"fixed", inset:0, zIndex:200, background:"rgba(0,0,0,0.7)", display:"flex", alignItems:"center", justifyContent:"center" }}>
          <div style={{ background:"#1e293b", borderRadius:20, padding:"28px 24px", textAlign:"center", maxWidth:300, width:"90%", boxShadow:"0 20px 60px rgba(0,0,0,0.5)" }}>
            <div style={{ fontSize:15, fontWeight:700, color:"#fff", marginBottom:8 }}>정말 삭제할까요?</div>
            <div style={{ fontSize:13, color:"#94a3b8", marginBottom:20 }}>{deleteConfirm.name}</div>
            <div style={{ display:"flex", gap:8 }}>
              <button onClick={function(){ setDeleteConfirm(null); }} style={{ flex:1, padding:"11px 0", borderRadius:10, border:"1px solid #334155", background:"transparent", color:"#94a3b8", fontWeight:600, cursor:"pointer" }}>취소</button>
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
    return (
      <div style={{ overflowX:"auto" }}>
        <table style={{ width:"100%", borderCollapse:"collapse", fontSize:13 }}>
          <thead>
            <tr style={{ background:"#0f172a" }}>
              {["종목명","종목코드","보유수량","평균단가","매입금액","현재가","평가액","손익","수익률",""].map(function(h, i) {
                var isNum = i >= 2 && i <= 8;
                return <th key={i} style={{ padding:"10px 12px", textAlign: isNum ? "right" : "center", color:"#94a3b8", fontWeight:600, fontSize:12, whiteSpace:"nowrap", borderBottom:"1px solid #334155" }}>{h}</th>;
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
                <tr key={s.id} style={{ background: isEven ? "#1e293b" : "#1a2744" }}>
                  <td style={{ padding:"10px 12px", color:"#f1f5f9", fontWeight:600, whiteSpace:"nowrap" }}>{s.stock_name}</td>
                  <td style={{ padding:"10px 12px", color:"#94a3b8", textAlign:"center" }}>{s.stock_code}</td>
                  <td style={{ padding:"10px 12px", color:"#e2e8f0", textAlign:"right" }}>{formatNum(s.quantity)}</td>
                  <td style={{ padding:"10px 12px", color:"#e2e8f0", textAlign:"right" }}>{formatNum(s.avg_price)}</td>
                  <td style={{ padding:"10px 12px", color:"#e2e8f0", textAlign:"right" }}>{formatNum(buy)}</td>
                  <td style={{ padding:"10px 12px", color:"#fbbf24", textAlign:"right", fontWeight:600 }}>{formatNum(s.current_price)}</td>
                  <td style={{ padding:"10px 12px", color:"#e2e8f0", textAlign:"right" }}>{formatNum(eval_)}</td>
                  <td style={{ padding:"10px 12px", textAlign:"right", fontWeight:700, color: rateColor(profit) }}>{(profit >= 0 ? "+" : "") + formatNum(profit)}</td>
                  <td style={{ padding:"10px 12px", textAlign:"right", fontWeight:700, color: rateColor(rate) }}>{formatRate(rate)}</td>
                  <td style={{ padding:"10px 8px", textAlign:"center", whiteSpace:"nowrap" }}>
                    <button onClick={function(){ setEditStock(s); setShowStockModal(true); }}
                      style={{ background:"#2563eb20", border:"none", color:"#60a5fa", borderRadius:5, padding:"3px 8px", fontSize:11, cursor:"pointer", marginRight:4 }}>수정</button>
                    <button onClick={function(){ setDeleteConfirm({ table:"stocks", id:s.id, name:s.stock_name }); }}
                      style={{ background:"#ef444420", border:"none", color:"#ef4444", borderRadius:5, padding:"3px 8px", fontSize:11, cursor:"pointer" }}>삭제</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
          {/* 소계 */}
          {stockList.length > 0 && (
            <tfoot>
              <tr style={{ background:"#0f172a" }}>
                <td colSpan={4} style={{ padding:"10px 12px", color:"#94a3b8", fontWeight:700, fontSize:12 }}>소 계 ({stockList.length}종목)</td>
                <td style={{ padding:"10px 12px", color:"#e2e8f0", textAlign:"right", fontWeight:700 }}>{formatNum(stockList.reduce(function(s,r){ return s+calcBuyAmount(r); }, 0))}</td>
                <td></td>
                <td style={{ padding:"10px 12px", color:"#e2e8f0", textAlign:"right", fontWeight:700 }}>{formatNum(stockList.reduce(function(s,r){ return s+calcEvalAmount(r); }, 0))}</td>
                <td style={{ padding:"10px 12px", textAlign:"right", fontWeight:700, color: rateColor(stockList.reduce(function(s,r){ return s+calcProfit(r); }, 0)) }}>
                  {(function(){ var p=stockList.reduce(function(s,r){ return s+calcProfit(r); }, 0); return (p>=0?"+":"")+formatNum(p); })()}
                </td>
                <td style={{ padding:"10px 12px", textAlign:"right", fontWeight:700, color: rateColor(totalRate) }}>{formatRate(totalRate)}</td>
                <td></td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    );
  }
}

// 계좌 모달
function AccountModal(props) {
  var [form, setForm] = useState({
    account_no: props.account ? props.account.account_no : "",
    account_name: props.account ? props.account.account_name : "",
    cash: props.account ? props.account.cash : 0,
    sort_order: props.account ? props.account.sort_order : 0,
  });

  function set(key, val) { setForm(function(p){ return Object.assign({}, p, { [key]: val }); }); }

  return (
    <div style={{ position:"fixed", inset:0, zIndex:200, background:"rgba(0,0,0,0.7)", display:"flex", alignItems:"center", justifyContent:"center" }}>
      <div style={{ background:"#1e293b", borderRadius:20, padding:"28px 24px", width:"100%", maxWidth:380, boxShadow:"0 20px 60px rgba(0,0,0,0.5)" }}>
        <div style={{ fontSize:16, fontWeight:800, color:"#fff", marginBottom:20 }}>{props.account ? "계좌 수정" : "계좌 추가"}</div>
        {[
          { label:"계좌명", key:"account_name", type:"text", placeholder:"예: 키움증권" },
          { label:"계좌번호", key:"account_no", type:"text", placeholder:"예: 1234-5678" },
          { label:"보유현금", key:"cash", type:"number", placeholder:"0" },
          { label:"정렬순서", key:"sort_order", type:"number", placeholder:"0" },
        ].map(function(f) {
          return (
            <div key={f.key} style={{ marginBottom:14 }}>
              <div style={{ fontSize:12, color:"#94a3b8", marginBottom:4 }}>{f.label}</div>
              <input type={f.type} value={form[f.key]} placeholder={f.placeholder}
                onChange={function(e){ set(f.key, f.type==="number" ? parseInt(e.target.value)||0 : e.target.value); }}
                style={{ width:"100%", padding:"10px 12px", borderRadius:8, border:"1px solid #334155", background:"#0f172a", color:"#fff", fontSize:13, outline:"none", boxSizing:"border-box" }}/>
            </div>
          );
        })}
        <div style={{ display:"flex", gap:8, marginTop:20 }}>
          <button onClick={props.onClose} style={{ flex:1, padding:"11px 0", borderRadius:10, border:"1px solid #334155", background:"transparent", color:"#94a3b8", fontWeight:600, cursor:"pointer" }}>취소</button>
          <button onClick={function(){ props.onSave(form); }} style={{ flex:1, padding:"11px 0", borderRadius:10, border:"none", background:"#2563eb", color:"#fff", fontWeight:700, cursor:"pointer" }}>저장</button>
        </div>
      </div>
    </div>
  );
}

// 종목 모달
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
    <div style={{ position:"fixed", inset:0, zIndex:200, background:"rgba(0,0,0,0.7)", display:"flex", alignItems:"center", justifyContent:"center" }}>
      <div style={{ background:"#1e293b", borderRadius:20, padding:"28px 24px", width:"100%", maxWidth:400, boxShadow:"0 20px 60px rgba(0,0,0,0.5)" }}>
        <div style={{ fontSize:16, fontWeight:800, color:"#fff", marginBottom:20 }}>{props.stock ? "종목 수정" : "종목 추가"}</div>

        <div style={{ marginBottom:14 }}>
          <div style={{ fontSize:12, color:"#94a3b8", marginBottom:4 }}>계좌</div>
          <select value={form.account_id || ""}
            onChange={function(e){ set("account_id", parseInt(e.target.value)); }}
            style={{ width:"100%", padding:"10px 12px", borderRadius:8, border:"1px solid #334155", background:"#0f172a", color:"#fff", fontSize:13, outline:"none", boxSizing:"border-box" }}>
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
              <div style={{ fontSize:12, color:"#94a3b8", marginBottom:4 }}>{f.label}</div>
              <input type={f.type} value={form[f.key]} placeholder={f.placeholder}
                onChange={function(e){ set(f.key, f.type==="number" ? parseInt(e.target.value)||0 : e.target.value); }}
                style={{ width:"100%", padding:"10px 12px", borderRadius:8, border:"1px solid #334155", background:"#0f172a", color:"#fff", fontSize:13, outline:"none", boxSizing:"border-box" }}/>
            </div>
          );
        })}

        <div style={{ background:"#0f172a", borderRadius:8, padding:"10px 12px", marginBottom:16, fontSize:12, color:"#94a3b8" }}>
          매입금액: <b style={{ color:"#fff" }}>{Number(buyAmount).toLocaleString("ko-KR")}원</b>
        </div>

        <div style={{ display:"flex", gap:8 }}>
          <button onClick={props.onClose} style={{ flex:1, padding:"11px 0", borderRadius:10, border:"1px solid #334155", background:"transparent", color:"#94a3b8", fontWeight:600, cursor:"pointer" }}>취소</button>
          <button onClick={function(){ props.onSave(form); }} style={{ flex:1, padding:"11px 0", borderRadius:10, border:"none", background:"#2563eb", color:"#fff", fontWeight:700, cursor:"pointer" }}>저장</button>
        </div>
      </div>
    </div>
  );
}

// KIS API 키 모달
function KisModal(props) {
  var [key, setKey] = useState(props.appKey || "");
  var [secret, setSecret] = useState(props.appSecret || "");
  return (
    <div style={{ position:"fixed", inset:0, zIndex:200, background:"rgba(0,0,0,0.7)", display:"flex", alignItems:"center", justifyContent:"center" }}>
      <div style={{ background:"#1e293b", borderRadius:20, padding:"28px 24px", width:"100%", maxWidth:400, boxShadow:"0 20px 60px rgba(0,0,0,0.5)" }}>
        <div style={{ fontSize:16, fontWeight:800, color:"#fff", marginBottom:8 }}>한국투자증권 API 설정</div>
        <div style={{ fontSize:12, color:"#94a3b8", marginBottom:20 }}>apiportal.koreainvestment.com 에서 발급받은 키를 입력하세요</div>
        <div style={{ marginBottom:14 }}>
          <div style={{ fontSize:12, color:"#94a3b8", marginBottom:4 }}>APP KEY</div>
          <input type="text" value={key} placeholder="APP KEY 입력"
            onChange={function(e){ setKey(e.target.value); }}
            style={{ width:"100%", padding:"10px 12px", borderRadius:8, border:"1px solid #334155", background:"#0f172a", color:"#fff", fontSize:13, outline:"none", boxSizing:"border-box" }}/>
        </div>
        <div style={{ marginBottom:20 }}>
          <div style={{ fontSize:12, color:"#94a3b8", marginBottom:4 }}>APP SECRET</div>
          <input type="password" value={secret} placeholder="APP SECRET 입력"
            onChange={function(e){ setSecret(e.target.value); }}
            style={{ width:"100%", padding:"10px 12px", borderRadius:8, border:"1px solid #334155", background:"#0f172a", color:"#fff", fontSize:13, outline:"none", boxSizing:"border-box" }}/>
        </div>
        <div style={{ display:"flex", gap:8 }}>
          <button onClick={props.onClose} style={{ flex:1, padding:"11px 0", borderRadius:10, border:"1px solid #334155", background:"transparent", color:"#94a3b8", fontWeight:600, cursor:"pointer" }}>취소</button>
          <button onClick={function(){ props.onSave(key, secret); }} style={{ flex:1, padding:"11px 0", borderRadius:10, border:"none", background:"#16a34a", color:"#fff", fontWeight:700, cursor:"pointer" }}>저장 후 갱신</button>
        </div>
      </div>
    </div>
  );
}
