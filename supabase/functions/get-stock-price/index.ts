// Supabase Edge Function - 한국투자증권 현재가 조회
// 파일 위치: supabase/functions/get-stock-price/index.ts

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

async function getKisToken(appKey: string, appSecret: string): Promise<string> {
  const res = await fetch("https://openapi.koreainvestment.com:9443/oauth2/tokenP", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      grant_type: "client_credentials",
      appkey: appKey,
      appsecret: appSecret,
    }),
  });
  const data = await res.json();
  if (!data.access_token) throw new Error("토큰 발급 실패: " + JSON.stringify(data));
  return data.access_token;
}

async function getPrice(stockCode: string, appKey: string, appSecret: string, token: string): Promise<number> {
  const res = await fetch(
    "https://openapi.koreainvestment.com:9443/uapi/domestic-stock/v1/quotations/inquire-price" +
    "?fid_cond_mrkt_div_code=J&fid_input_iscd=" + stockCode,
    {
      headers: {
        "Content-Type": "application/json",
        "authorization": "Bearer " + token,
        "appkey": appKey,
        "appsecret": appSecret,
        "tr_id": "FHKST01010100",
      },
    }
  );
  const data = await res.json();
  const price = parseInt(data.output?.stck_prpr || "0");
  return price;
}

Deno.serve(async (req) => {
  // CORS preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { stockCodes, appKey, appSecret } = await req.json();

    if (!stockCodes || !appKey || !appSecret) {
      return new Response(
        JSON.stringify({ error: "stockCodes, appKey, appSecret 필수" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 토큰 발급
    const token = await getKisToken(appKey, appSecret);

    // 종목별 현재가 조회
    const results: Record<string, number> = {};

    for (const code of stockCodes) {
      try {
        const price = await getPrice(code, appKey, appSecret, token);
        results[code] = price;
        // 요청 간격 (과부하 방지)
        await new Promise((r) => setTimeout(r, 200));
      } catch (e) {
        console.error("종목 오류:", code, e);
        results[code] = 0;
      }
    }

    return new Response(
      JSON.stringify({ prices: results }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );

  } catch (e) {
    return new Response(
      JSON.stringify({ error: e.message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
