import { formatCurrencyBRLStrict } from "@/lib/metaIntegrationCore";
import {
  buildReportSnapshot,
  classifyMetaEvent,
  computeUnitCost,
  formatMetricVectorSummary,
} from "@/lib/metricsDomain";
import type { ExtractedCampaign } from "@/lib/ocr.functions";

export type QuickReportMode =
  | "standard_auto"
  | "ecommerce_sales"
  | "complete"
  | "objective"
  | "campaigns";

export interface QuickReportCampaign {
  id: string;
  name: string;
  status?: string;
  cost: number;
  impressions: number;
  clicks: number;
  inlineLinkClicks?: number;
  allClicks?: number;
  conversions: number;
  purchaseValue?: number;
  reach: number;
  cpl?: number | null;
  cpc?: number | null;
  cpm?: number | null;
  ctr?: number | null;
  objective: string;
  resultType?: string;
  campaignType?: string;
  platform: "meta" | "google";
  selected: boolean;
}

export function fmtBRLWithSymbol(v: number | null | undefined): string {
  const f = formatCurrencyBRLStrict(v ?? null);
  return f ? `R$ ${f}` : "R$ 0,00";
}

/**
 * Pós-processamento determinístico idêntico ao motor de Upload (/_app/upload),
 * corrigindo campanhas de tráfego Google Ads e fallback matemático de leads Meta Ads.
 */
export function postProcessExtractedCampaigns(
  campaigns: ExtractedCampaign[],
  platform: "meta" | "google"
): ExtractedCampaign[] {
  return (campaigns ?? []).map((c) => {
    if (platform === "google") {
      const noConv = !c.conversions || c.conversions === 0;
      const trafficName = /visita|site|trafego|tráfego|click|clique/i.test(c.name || "");
      if (noConv || trafficName) {
        const derivedCpc = c.cpc || (c.cost && c.clicks ? c.cost / c.clicks : null);
        return {
          ...c,
          conversions: c.clicks || c.conversions || 0,
          cpl: derivedCpc,
          result_type: "Clique no site",
        };
      }
      return c;
    }

    if (platform !== "meta") return c;
    if (!c.cpl || c.cpl <= 0 || !c.cost || c.cost <= 0) return c;
    const implied = Math.round(c.cost / c.cpl);
    const noConversions = !c.conversions || c.conversions === 0;
    if (noConversions) return { ...c, conversions: implied };
    if (implied > 0 && c.conversions! > 0 && implied / c.conversions! > 5) {
      return { ...c, conversions: implied, result_type: "Conversa por mensagem iniciada" };
    }
    return c;
  });
}

/**
 * Heurística idêntica ao Motor de Relatórios (/_app/relatorios) para classificar objetivos.
 */
export function detectQuickCampaignObjective(
  campName: string = "",
  resultType: string = "",
  isVehicleStore: boolean = false
): string {
  const name = (campName || "").toLowerCase();
  const rt = (resultType || "").toLowerCase();
  const rtUpper = (resultType || "").toUpperCase();
  const isCarDealership =
    isVehicleStore ||
    name.includes("veiculo") ||
    name.includes("veículo") ||
    name.includes("carro") ||
    name.includes("auto") ||
    name.includes("moto") ||
    name.includes("estoque");

  if (rtUpper === "MESSAGES") {
    return isCarDealership ? "🚗 Mensagens nos veículos" : "💬 Mensagens";
  }
  if (rtUpper === "INSTAGRAM_PROFILE") return "📱 Visitas ao Perfil";
  if (rtUpper === "LANDING_PAGE_VIEWS") return "🌐 Visualizações na Página";
  if (rtUpper === "PURCHASES") return "💳 Conversões / Compras";
  if (rtUpper === "LEADS") {
    return /consignado|compramos seu carro/i.test(name) ? "🚗 Consignado" : "📧 Cadastros / Leads";
  }
  if (rtUpper === "VIDEO_VIEWS") return "▶️ Thru-Play";
  if (rtUpper === "REACH") return "👁️ Alcance e Impressões";
  if (rtUpper === "LINK_CLICKS") return "👆 Cliques no Link";
  if (rtUpper === "UNKNOWN") return "📌 Outros / Revisar";

  if (
    rt.includes("consignado") ||
    name.includes("consignado") ||
    name.includes("compramos seu carro") ||
    name.includes("avaliacao") ||
    name.includes("avaliação") ||
    name.includes("compra de veiculo") ||
    name.includes("compra de carro")
  ) {
    return "🚗 Consignado";
  }

  if (
    rt.includes("perfil") ||
    rt.includes("profile") ||
    name.includes("visita ao perfil") ||
    name.includes("visitas ao perfil") ||
    name.includes("post do instagram") ||
    name.includes("post do ig") ||
    name.includes("perfil") ||
    name.includes("visitas perfil") ||
    name.includes("visita perfil") ||
    name.includes("| insta") ||
    name.includes("- insta") ||
    name.includes(" insta") ||
    name.endsWith("insta")
  ) {
    return "📱 Visitas ao Perfil";
  }

  if (
    rt.includes("página de destino") ||
    rt.includes("pagina de destino") ||
    rt.includes("landing_page") ||
    rt.includes("visualizações da página") ||
    rt.includes("visualização da página") ||
    name.includes("cardapio") ||
    name.includes("cardápio") ||
    name.includes("landing") ||
    name.includes("pagina de destino") ||
    name.includes("página de destino") ||
    name.includes("lp ") ||
    name.includes("pagina") ||
    name.includes("página")
  ) {
    return "🌐 Visualizações na Página";
  }

  if (
    rt.includes("compra") ||
    rt.includes("purchase") ||
    rt.includes("pedido") ||
    rt.includes("checkout") ||
    name.includes("compra") ||
    name.includes("pedido") ||
    name.includes("checkout") ||
    name.includes("cmp de vendas") ||
    name.includes("delivery")
  ) {
    return "💳 Conversões / Compras";
  }

  if (
    rt.includes("cadastro") ||
    rt.includes("lead") ||
    name.includes("formulario") ||
    name.includes("formulário") ||
    name.includes("cadastro") ||
    (/\bleads?\b/i.test(name) &&
      !name.includes("msg") &&
      !name.includes("wpp") &&
      !name.includes("whatsapp") &&
      !name.includes("conversa"))
  ) {
    return "📧 Cadastros / Leads";
  }

  if (
    rt.includes("conversa") ||
    rt.includes("mensagem") ||
    rt.includes("message") ||
    rt.includes("whatsapp") ||
    rt.includes("direct") ||
    name.includes("mensagem") ||
    name.includes("mensagens") ||
    name.includes("whatsapp") ||
    name.includes("wpp") ||
    name.includes("msg") ||
    name.includes("conversa") ||
    name.includes("direct") ||
    name.includes("grupo de vendedores") ||
    name.includes("vendedores") ||
    name.includes("atendimento") ||
    name.includes("vaga")
  ) {
    return isCarDealership ? "🚗 Mensagens nos veículos" : "💬 Mensagens";
  }

  if (
    rt.includes("thruplay") ||
    rt.includes("vídeo") ||
    rt.includes("video") ||
    rt.includes("plays") ||
    name.includes("thruplay") ||
    name.includes("vídeo") ||
    name.includes("video") ||
    name.includes("reels")
  ) {
    return "▶️ Thru-Play";
  }

  if (
    rt.includes("alcance") ||
    rt.includes("reach") ||
    rt.includes("impressão") ||
    rt.includes("impressões") ||
    rt.includes("impression") ||
    rt.includes("reconhecimento") ||
    name.includes("alcance") ||
    name.includes("reconhecimento") ||
    name.includes("awareness") ||
    name.includes("artes") ||
    name.includes("branding")
  ) {
    return "👁️ Alcance e Impressões";
  }

  if (
    rt.includes("clique") ||
    rt.includes("click") ||
    rt.includes("link") ||
    name.includes("clique") ||
    name.includes("click") ||
    name.includes("link") ||
    name.includes("trafego") ||
    name.includes("tráfego") ||
    name.includes("canal")
  ) {
    return "👆 Cliques no Link";
  }

  if (
    rt.includes("engajamento") ||
    rt.includes("engagement") ||
    name.includes("engajamento")
  ) {
    return "🔥 Engajamento";
  }

  return "📌 Outros / Revisar";
}

export function getCurrentMonthPeriodLabel(): string {
  const months = [
    "JANEIRO",
    "FEVEREIRO",
    "MARÇO",
    "ABRIL",
    "MAIO",
    "JUNHO",
    "JULHO",
    "AGOSTO",
    "SETEMBRO",
    "OUTUBRO",
    "NOVEMBRO",
    "DEZEMBRO",
  ];
  const now = new Date();
  return `${months[now.getMonth()]} ${now.getFullYear()}`;
}

/**
 * Monta a mensagem final do relatório para WhatsApp de forma 100% local (sem banco/Supabase),
 * mantendo paridade exata com o Motor de Relatórios principal (/_app/relatorios).
 */
export function buildQuickReportMessage(params: {
  campaigns: QuickReportCampaign[];
  reportMode: QuickReportMode;
  clientName: string;
  periodText: string;
  salesRevenue?: string;
  salesOrders?: string;
}): string {
  const {
    campaigns,
    reportMode,
    clientName,
    periodText,
    salesRevenue = "",
    salesOrders = "",
  } = params;

  const selected = campaigns.filter((c) => c.selected);
  if (selected.length === 0) return "";

  const isVehicleContext = /veic|veíc|car|auto|moto|repass|multimarc/i.test(
    `${clientName || ""} ${selected.map((c) => c.name).join(" ")}`
  );

  const totalCost = selected.reduce((sum, c) => sum + c.cost, 0);
  const totalReach = selected.reduce((sum, c) => sum + c.reach, 0);
  const totalImps = selected.reduce((sum, c) => sum + c.impressions, 0);
  const totalLinkClicks = selected.reduce((sum, c) => sum + Number(c.inlineLinkClicks ?? c.clicks ?? 0), 0);
  const totalAllClicks = selected.reduce((sum, c) => sum + Number(c.allClicks ?? c.clicks ?? 0), 0);

  const groupedTypes = new Map<
    string,
    {
      cost: number;
      results: number;
      purchaseValue: number;
      reach: number;
      impressions: number;
      linkClicks: number;
      unitPlural: string;
      isReach: boolean;
      isClick: boolean;
    }
  >();
  const platforms = new Set<string>();

  selected.forEach((c) => {
    platforms.add(c.platform === "google" ? "Google Ads" : "Meta Ads");
    const linkClk = Number(c.inlineLinkClicks ?? c.clicks ?? 0);
    const ev = classifyMetaEvent({
      campaignName: c.name,
      resultType: c.resultType || c.objective,
      isVehicleContext,
    });
    const isClickBased = ev.category === "LINK_CLICKS" || c.objective.includes("Cliques");
    const isReachBased = ev.category === "REACH" || c.objective.includes("Alcance");

    let resultValue = Number(c.conversions || 0);
    if (isClickBased) resultValue = linkClk;
    if (isReachBased) resultValue = c.reach > 0 ? c.reach : Number(c.conversions || 0);

    const cur = groupedTypes.get(c.objective) || {
      cost: 0,
      results: 0,
      purchaseValue: 0,
      reach: 0,
      impressions: 0,
      linkClicks: 0,
      unitPlural: ev.unitPlural,
      isReach: isReachBased,
      isClick: isClickBased,
    };
    cur.cost += c.cost;
    cur.results += resultValue;
    cur.purchaseValue += Number(c.purchaseValue || 0);
    cur.reach += c.reach;
    cur.impressions += c.impressions;
    cur.linkClicks += linkClk;
    groupedTypes.set(c.objective, cur);
  });

  const snapshot = buildReportSnapshot({
    clientName: clientName || "Cliente",
    accountName: clientName || "Cliente",
    dateFrom: "2026-01-01",
    dateTo: "2026-01-01",
    source: "upload_quick",
    campaigns: selected.map((c) => ({
      id: c.id,
      name: c.name,
      cost: c.cost,
      impressions: c.impressions,
      reach: c.reach,
      clicks: Number(c.inlineLinkClicks ?? c.clicks ?? 0),
      inlineLinkClicks: Number(c.inlineLinkClicks ?? c.clicks ?? 0),
      allClicks: Number(c.allClicks ?? c.clicks ?? 0),
      conversions: c.conversions,
      purchaseValue: Number(c.purchaseValue || 0),
      resultType: c.resultType || c.objective,
      isVehicleContext,
    })),
  });

  const snapSummary = snapshot.summary;
  const vectorSummary = formatMetricVectorSummary(snapSummary.metricVector);
  const platformString = Array.from(platforms).join(" & ");
  const displayPeriod = periodText.trim() || getCurrentMonthPeriodLabel();
  const storeName = clientName.trim();

  const formatUnitCostText = (
    costVal: number,
    resVal: number,
    zeroResMsg = "Não calculável"
  ) => {
    if (!Number.isFinite(costVal) || !Number.isFinite(resVal) || resVal <= 0) return zeroResMsg;
    if (costVal <= 0) return "Não calculável (gasto zero)";
    return fmtBRLWithSymbol(costVal / resVal);
  };

  if (reportMode === "standard_auto") {
    const isConsignado = (c: QuickReportCampaign) =>
      /consignado/i.test(c.name) || c.objective.toLowerCase().includes("consignado");

    const isSales = (c: QuickReportCampaign) =>
      c.resultType === "PURCHASES" ||
      c.objective.includes("Compras") ||
      c.objective.includes("Vendas");

    const isReachOrImpression = (c: QuickReportCampaign) =>
      c.objective.includes("Alcance") ||
      c.objective.includes("Thru-Play") ||
      c.objective.includes("Vídeo") ||
      /alcance|reconhecimento|impress[õo]es|plays|vídeo|video|artes/i.test(c.name);

    const isProfile = (c: QuickReportCampaign) =>
      c.objective.includes("Perfil") ||
      /visita.*perfil|perfil.*instagram|post.*instagram|insta/i.test(c.name);

    const isPage = (c: QuickReportCampaign) =>
      c.objective.includes("Página") ||
      c.objective.includes("Pagina") ||
      /página.*destino|pagina.*destino|site|cardapio|landing|grupo.*vendedores/i.test(c.name);

    const isLink = (c: QuickReportCampaign) =>
      c.objective.includes("Cliques") ||
      /clique.*link|link.*click|trafego.*nc|canal.*wpp/i.test(c.name);

    const isLeadForm = (c: QuickReportCampaign) =>
      !isConsignado(c) &&
      (c.resultType === "LEADS" ||
        c.objective.includes("Cadastros") ||
        c.objective.includes("Leads") ||
        /cadastro|formul[aá]rio|\bleads?\b/i.test(c.resultType || "")) &&
      !c.objective.includes("Mensagens") &&
      !c.objective.includes("WhatsApp") &&
      !c.objective.includes("veículo") &&
      !c.objective.includes("veiculo");

    const isCarMsg = (c: QuickReportCampaign) =>
      c.objective.includes("veículo") ||
      c.objective.includes("veiculo") ||
      c.objective.includes("Mensagens nos veículos") ||
      (!isConsignado(c) &&
        !isSales(c) &&
        !isLeadForm(c) &&
        !isReachOrImpression(c) &&
        !isProfile(c) &&
        !isPage(c) &&
        !isLink(c) &&
        isVehicleContext);

    const isGeneralMsg = (c: QuickReportCampaign) =>
      (c.objective.includes("Mensagens") ||
        c.objective.includes("WhatsApp") ||
        c.objective.includes("Direct")) &&
      !isCarMsg(c) &&
      !isLeadForm(c) &&
      !isSales(c);

    const salesStdCampaigns = selected.filter((c) => isSales(c) && !isConsignado(c));
    const carMsgCampaigns = selected.filter((c) => isCarMsg(c));
    const leadFormCampaigns = selected.filter((c) => isLeadForm(c));
    const reachCampaigns = selected.filter(
      (c) => isReachOrImpression(c) && !isConsignado(c) && !isSales(c)
    );
    const consignadoCampaigns = selected.filter((c) => isConsignado(c));
    const profileCampaigns = selected.filter(
      (c) => isProfile(c) && !isReachOrImpression(c) && !isConsignado(c) && !isSales(c)
    );
    const pageCampaigns = selected.filter(
      (c) => isPage(c) && !isReachOrImpression(c) && !isConsignado(c) && !isSales(c)
    );
    const linkCampaigns = selected.filter(
      (c) => isLink(c) && !isReachOrImpression(c) && !isConsignado(c) && !isSales(c)
    );
    const generalMsgCampaigns = selected.filter((c) => isGeneralMsg(c));

    const handledIds = new Set([
      ...salesStdCampaigns.map((c) => c.id),
      ...carMsgCampaigns.map((c) => c.id),
      ...leadFormCampaigns.map((c) => c.id),
      ...reachCampaigns.map((c) => c.id),
      ...consignadoCampaigns.map((c) => c.id),
      ...profileCampaigns.map((c) => c.id),
      ...pageCampaigns.map((c) => c.id),
      ...linkCampaigns.map((c) => c.id),
      ...generalMsgCampaigns.map((c) => c.id),
    ]);
    const otherCampaigns = selected.filter((c) => !handledIds.has(c.id));
    if (otherCampaigns.length > 0) {
      if (isVehicleContext) {
        carMsgCampaigns.push(...otherCampaigns);
      } else {
        generalMsgCampaigns.push(...otherCampaigns);
      }
    }

    let txt = `Relatório de performance: \n`;
    if (storeName) {
      txt += `Loja: ${storeName}\n`;
    }
    txt += ` *Período:* ${displayPeriod.toUpperCase()}\n\n`;

    if (salesStdCampaigns.length > 0) {
      const costSalesStd = salesStdCampaigns.reduce((s, c) => s + c.cost, 0);
      const purchasesStd = salesStdCampaigns.reduce((s, c) => s + Number(c.conversions || 0), 0);
      const revenueStd = salesStdCampaigns.reduce((s, c) => s + Number(c.purchaseValue || 0), 0);
      const reachSalesStd = salesStdCampaigns.reduce((s, c) => s + Number(c.reach || 0), 0);
      const impsSalesStd = salesStdCampaigns.reduce((s, c) => s + Number(c.impressions || 0), 0);
      const cpaStd = computeUnitCost(costSalesStd, purchasesStd, "PURCHASES");
      const roasStd = costSalesStd > 0 && revenueStd > 0 ? revenueStd / costSalesStd : null;
      txt += `*Campanha de Compras / Vendas:*\n`;
      txt += ` Investimento: ${fmtBRLWithSymbol(costSalesStd)}\n`;
      txt += ` Compras atribuídas: ${purchasesStd.toLocaleString("pt-BR")}\n`;
      txt += ` CPA (Custo por compra): ${
        cpaStd !== null
          ? fmtBRLWithSymbol(cpaStd)
          : costSalesStd <= 0 && purchasesStd > 0
            ? "Não calculável (gasto zero)"
            : "Não calculável (0 compras)"
      }\n`;
      if (revenueStd > 0) {
        txt += ` Valor de compra (Receita): ${fmtBRLWithSymbol(revenueStd)}${
          roasStd !== null ? ` (ROAS ${roasStd.toFixed(2)}x)` : ""
        }\n`;
      }
      if (reachSalesStd > 0) txt += ` Alcance: ${reachSalesStd.toLocaleString("pt-BR")}\n`;
      if (impsSalesStd > 0) txt += ` Impressões: ${impsSalesStd.toLocaleString("pt-BR")}\n`;
      txt += `\n`;
    }

    if (carMsgCampaigns.length > 0) {
      const costMsg = carMsgCampaigns.reduce((s, c) => s + c.cost, 0);
      const leadsMsg = carMsgCampaigns.reduce((s, c) => s + Number(c.conversions || 0), 0);
      const reachMsg = carMsgCampaigns.reduce((s, c) => s + Number(c.reach || 0), 0);
      const impsMsg = carMsgCampaigns.reduce((s, c) => s + Number(c.impressions || 0), 0);
      txt += `*Campanha de mensagens nos veiculos:*\n`;
      txt += ` Investimento: ${fmtBRLWithSymbol(costMsg)}\n`;
      txt += ` Total de conversas / leads: ${leadsMsg.toLocaleString("pt-BR")}\n`;
      txt += ` Custo por resultado: ${formatUnitCostText(costMsg, leadsMsg, "Não calculável (0 resultados)")}\n`;
      if (reachMsg > 0) txt += ` Alcance: ${reachMsg.toLocaleString("pt-BR")}\n`;
      if (impsMsg > 0) txt += ` Impressões: ${impsMsg.toLocaleString("pt-BR")}\n`;
      txt += `\n`;
    }

    if (generalMsgCampaigns.length > 0) {
      const costMsg = generalMsgCampaigns.reduce((s, c) => s + c.cost, 0);
      const leadsMsg = generalMsgCampaigns.reduce((s, c) => s + Number(c.conversions || 0), 0);
      const reachMsg = generalMsgCampaigns.reduce((s, c) => s + Number(c.reach || 0), 0);
      const impsMsg = generalMsgCampaigns.reduce((s, c) => s + Number(c.impressions || 0), 0);
      txt += `*Campanha de Mensagens / WhatsApp:*\n`;
      txt += ` Investimento: ${fmtBRLWithSymbol(costMsg)}\n`;
      txt += ` Total de conversas: ${leadsMsg.toLocaleString("pt-BR")}\n`;
      txt += ` Custo por conversa: ${formatUnitCostText(costMsg, leadsMsg, "Não calculável (0 conversas)")}\n`;
      if (reachMsg > 0) txt += ` Alcance: ${reachMsg.toLocaleString("pt-BR")}\n`;
      if (impsMsg > 0) txt += ` Impressões: ${impsMsg.toLocaleString("pt-BR")}\n`;
      txt += `\n`;
    }

    if (leadFormCampaigns.length > 0) {
      const costLeads = leadFormCampaigns.reduce((s, c) => s + c.cost, 0);
      const totalLeads = leadFormCampaigns.reduce((s, c) => s + Number(c.conversions || 0), 0);
      const reachLeads = leadFormCampaigns.reduce((s, c) => s + Number(c.reach || 0), 0);
      const impsLeads = leadFormCampaigns.reduce((s, c) => s + Number(c.impressions || 0), 0);
      txt += `*Campanha de Cadastros / Leads:*\n`;
      txt += ` Investimento: ${fmtBRLWithSymbol(costLeads)}\n`;
      txt += ` Total de cadastros / leads: ${totalLeads.toLocaleString("pt-BR")}\n`;
      txt += ` Custo por cadastro (CPL): ${formatUnitCostText(costLeads, totalLeads, "Não calculável (0 leads)")}\n`;
      if (reachLeads > 0) txt += ` Alcance: ${reachLeads.toLocaleString("pt-BR")}\n`;
      if (impsLeads > 0) txt += ` Impressões: ${impsLeads.toLocaleString("pt-BR")}\n`;
      txt += `\n`;
    }

    if (reachCampaigns.length > 0) {
      const costReach = reachCampaigns.reduce((s, c) => s + c.cost, 0);
      const reachedPeople = reachCampaigns.reduce(
        (s, c) => s + (c.reach > 0 ? c.reach : Number(c.conversions || 0)),
        0
      );
      const impsReach = reachCampaigns.reduce((s, c) => s + c.impressions, 0);
      const costPer1kReach = computeUnitCost(costReach, reachedPeople, "REACH");
      const cpmReach = costReach > 0 && impsReach > 0 ? (costReach / impsReach) * 1000 : null;
      txt += `*Campanha de Alcance e Impressões:*\n`;
      txt += `Investimento: ${fmtBRLWithSymbol(costReach)}\n`;
      txt += `Alcance: ${reachedPeople.toLocaleString("pt-BR")}\n`;
      txt += `Custo por 1.000 contas alcançadas: ${
        costPer1kReach !== null
          ? fmtBRLWithSymbol(costPer1kReach)
          : costReach <= 0 && reachedPeople > 0
            ? "Não calculável (gasto zero)"
            : "Não calculável"
      }\n`;
      if (impsReach > 0) {
        txt += `Impressões: ${impsReach.toLocaleString("pt-BR")}${
          cpmReach !== null ? ` (CPM: ${fmtBRLWithSymbol(cpmReach)})` : ""
        }\n`;
      }
      txt += `\n`;
    }

    if (consignadoCampaigns.length > 0) {
      const costCons = consignadoCampaigns.reduce((s, c) => s + c.cost, 0);
      const leadsCons = consignadoCampaigns.reduce(
        (s, c) => s + (c.conversions > 0 ? c.conversions : 0),
        0
      );
      const reachCons = consignadoCampaigns.reduce((s, c) => s + Number(c.reach || 0), 0);
      const impsCons = consignadoCampaigns.reduce((s, c) => s + Number(c.impressions || 0), 0);
      txt += `*Campanha de consignado* \n`;
      txt += `Total de leads: ${leadsCons.toLocaleString("pt-BR")}\n`;
      txt += `Custo por leads: ${formatUnitCostText(costCons, leadsCons)}\n`;
      txt += `Investimento: ${fmtBRLWithSymbol(costCons)}\n`;
      if (reachCons > 0) txt += `Alcance: ${reachCons.toLocaleString("pt-BR")}\n`;
      if (impsCons > 0) txt += `Impressões: ${impsCons.toLocaleString("pt-BR")}\n`;
      txt += `\n`;
    }

    if (profileCampaigns.length > 0) {
      const costProf = profileCampaigns.reduce((s, c) => s + c.cost, 0);
      const visitsProf = profileCampaigns.reduce((s, c) => s + Number(c.conversions || 0), 0);
      const reachProf = profileCampaigns.reduce((s, c) => s + Number(c.reach || 0), 0);
      const impsProf = profileCampaigns.reduce((s, c) => s + Number(c.impressions || 0), 0);
      txt += `*Campanha de Visitas ao Perfil:*\n`;
      txt += `Investimento: ${fmtBRLWithSymbol(costProf)}\n`;
      txt += `Visitas ao perfil: ${visitsProf.toLocaleString("pt-BR")}\n`;
      txt += `Custo por visita: ${formatUnitCostText(costProf, visitsProf)}\n`;
      if (reachProf > 0) txt += `Alcance: ${reachProf.toLocaleString("pt-BR")}\n`;
      if (impsProf > 0) txt += `Impressões: ${impsProf.toLocaleString("pt-BR")}\n`;
      txt += `\n`;
    }

    if (pageCampaigns.length > 0) {
      const costViews = pageCampaigns.reduce((s, c) => s + c.cost, 0);
      const visitsViews = pageCampaigns.reduce((s, c) => s + Number(c.conversions || 0), 0);
      const reachViews = pageCampaigns.reduce((s, c) => s + Number(c.reach || 0), 0);
      const impsViews = pageCampaigns.reduce((s, c) => s + Number(c.impressions || 0), 0);
      txt += `*Visualizações na Página:*\n`;
      txt += `Investimento: ${fmtBRLWithSymbol(costViews)}\n`;
      txt += `Resultados: ${visitsViews.toLocaleString("pt-BR")} visitas\n`;
      txt += `Custo por visualizações: ${formatUnitCostText(costViews, visitsViews)}\n`;
      if (reachViews > 0) txt += `Alcance: ${reachViews.toLocaleString("pt-BR")}\n`;
      if (impsViews > 0) txt += `Impressões: ${impsViews.toLocaleString("pt-BR")}\n`;
      txt += `\n`;
    }

    if (linkCampaigns.length > 0) {
      const costLink = linkCampaigns.reduce((s, c) => s + c.cost, 0);
      const clicksLink = linkCampaigns.reduce((s, c) => s + (c.clicks || c.conversions || 0), 0);
      const reachLink = linkCampaigns.reduce((s, c) => s + Number(c.reach || 0), 0);
      const impsLink = linkCampaigns.reduce((s, c) => s + Number(c.impressions || 0), 0);
      const cpcLink = computeUnitCost(costLink, clicksLink, "LINK_CLICKS");
      txt += `*Campanha de Cliques no Link:*\n`;
      txt += `Investimento: ${fmtBRLWithSymbol(costLink)}\n`;
      txt += `Cliques no link: ${clicksLink.toLocaleString("pt-BR")}\n`;
      txt += `CPC Link: ${
        cpcLink !== null
          ? fmtBRLWithSymbol(cpcLink)
          : costLink <= 0 && clicksLink > 0
            ? "Não calculável (gasto zero)"
            : "Não calculável"
      }\n`;
      if (reachLink > 0) txt += `Alcance: ${reachLink.toLocaleString("pt-BR")}\n`;
      if (impsLink > 0) txt += `Impressões: ${impsLink.toLocaleString("pt-BR")}\n`;
      txt += `\n`;
    }

    return txt.trim();
  }

  if (reportMode === "ecommerce_sales") {
    const isPageViews = (c: QuickReportCampaign) =>
      c.objective.includes("Visualizações") ||
      c.objective.includes("Cliques") ||
      /site|cardapio|cardápio|página|destino|landing/i.test(c.name);

    const isSales = (c: QuickReportCampaign) =>
      c.resultType === "PURCHASES" ||
      c.objective.includes("Compras") ||
      c.objective.includes("Vendas") ||
      /compra|venda|vendas|purchase|pedido/i.test(c.name);

    const pageViewCampaigns = selected.filter((c) => isPageViews(c));
    const salesCampaigns = selected.filter((c) => isSales(c));

    const investViews = pageViewCampaigns.reduce((s, c) => s + c.cost, 0);
    const visitsCount = pageViewCampaigns.reduce(
      (s, c) => s + (c.objective.includes("Cliques") ? Number(c.clicks || 0) : Number(c.conversions || 0)),
      0
    );
    const costPerView = computeUnitCost(investViews, visitsCount, "LANDING_PAGE_VIEWS");
    const reachViews = pageViewCampaigns.reduce((s, c) => s + c.reach, 0);
    const impsViews = pageViewCampaigns.reduce((s, c) => s + c.impressions, 0);
    const cpmViews = investViews > 0 && impsViews > 0 ? (investViews / impsViews) * 1000 : null;

    const investSales = salesCampaigns.reduce((s, c) => s + c.cost, 0);
    const purchasesMeta = salesCampaigns.reduce((s, c) => s + c.conversions, 0);
    const purchaseRevenueMeta = salesCampaigns.reduce((s, c) => s + Number(c.purchaseValue || 0), 0);
    const cpaSales = computeUnitCost(investSales, purchasesMeta, "PURCHASES");
    const roasMeta = investSales > 0 && purchaseRevenueMeta > 0 ? purchaseRevenueMeta / investSales : null;
    const reachSales = salesCampaigns.reduce((s, c) => s + c.reach, 0);
    const impsSales = salesCampaigns.reduce((s, c) => s + c.impressions, 0);

    const numOrders = Number(String(salesOrders).replace(/\./g, "").replace(",", ".")) || 0;
    const parsedRevenue =
      Number(String(salesRevenue).replace(/[^\d.,]/g, "").replace(/\./g, "").replace(",", ".")) || 0;
    const formattedRevenue =
      parsedRevenue > 0
        ? parsedRevenue.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : salesRevenue || "0,00";

    const convRate =
      visitsCount > 0 && numOrders > 0
        ? ((numOrders / visitsCount) * 100).toFixed(2).replace(".", ",")
        : "0,00";

    let txt = `Relatório mensal: \n`;
    if (storeName) {
      txt += `Loja: ${storeName}\n`;
    }
    txt += ` *Período:* ${displayPeriod}\n\n`;

    txt += `*Totais Gerais:*\n`;
    txt += ` Investimento Total: R$ ${totalCost.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n`;
    if (totalReach > 0) txt += ` Alcance${selected.length > 1 ? " (soma)" : ""}: ${totalReach.toLocaleString("pt-BR")}\n`;
    if (totalImps > 0) txt += ` Impressões Totais: ${totalImps.toLocaleString("pt-BR")}\n`;
    txt += ` Taxa de conversão: ${convRate}%\n`;
    txt += ` Cálculo da taxa: ${numOrders.toLocaleString("pt-BR")} pedidos ÷ ${visitsCount.toLocaleString("pt-BR")} visualizações no site × 100 = ${convRate}%\n\n`;

    txt += `*Visualizações na Página:*\n`;
    txt += ` Investimento: R$ ${investViews.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n`;
    txt += ` Resultados: ${visitsCount.toLocaleString("pt-BR")} visitas\n`;
    txt += ` Custo por visualizações: ${
      costPerView !== null
        ? `R$ ${costPerView.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        : "Não calculável"
    }\n`;
    if (reachViews > 0) txt += ` Alcance: ${reachViews.toLocaleString("pt-BR")}\n`;
    txt += ` Impressões / Plays: ${impsViews.toLocaleString("pt-BR")}\n`;
    txt += ` CPM: ${
      cpmViews !== null
        ? `R$ ${cpmViews.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        : "Não calculável"
    }\n\n`;

    txt += `*Conversões / Compras:*\n`;
    txt += ` Investimento: R$ ${investSales.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n`;
    txt += ` Resultados: ${purchasesMeta.toLocaleString("pt-BR")}\n`;
    txt += ` CPA: ${
      cpaSales !== null
        ? `R$ ${cpaSales.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        : "Não calculável"
    }\n`;
    if (purchaseRevenueMeta > 0) {
      txt += ` Receita atribuída Meta: R$ ${purchaseRevenueMeta.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${
        roasMeta !== null ? ` (ROAS ${roasMeta.toFixed(2)}x)` : ""
      }\n`;
    }
    if (reachSales > 0) txt += ` Alcance: ${reachSales.toLocaleString("pt-BR")}\n`;
    if (impsSales > 0) txt += ` Impressões: ${impsSales.toLocaleString("pt-BR")}\n`;
    txt += `\n`;

    txt += `*No site/Cardápio:*\n`;
    txt += ` Faturamento Liquido: R$ ${formattedRevenue}\n`;
    txt += ` Resultados: ${numOrders.toLocaleString("pt-BR")} pedidos finalizados\n\n`;

    if (purchasesMeta > 0 && numOrders > 0) {
      txt += `*OBS:* Temos campanhas de venda com ${purchasesMeta} pedidos, esses ${purchasesMeta} pedidos estão inclusos nos ${numOrders.toLocaleString("pt-BR")} pedidos finalizados.\n`;
    }

    return txt.trim();
  }

  // Modos Analíticos: complete | objective | campaigns
  const buildHeader = () => {
    let txt = `Relatório de performance: \n`;
    if (storeName) {
      txt += `Loja: ${storeName}\n`;
    }
    txt += ` *Período:* ${displayPeriod}\n`;
    if (platformString) {
      txt += ` Plataformas: ${platformString}\n`;
    }
    txt += `\n`;
    return txt;
  };

  const buildTotais = () => {
    const selectedEvents = selected.map((c) =>
      classifyMetaEvent({
        campaignName: c.name,
        resultType: c.resultType || c.objective,
        isVehicleContext,
      })
    );
    const hasOnlyPurchases =
      selectedEvents.length > 0 && selectedEvents.every((ev) => ev.category === "PURCHASES");
    const hasMessages = selectedEvents.some((ev) => ev.category === "MESSAGES");
    const hasLeads = selectedEvents.some((ev) => ev.category === "LEADS");
    const totalResultLabel = hasOnlyPurchases
      ? "Compras"
      : hasMessages && hasLeads
        ? "Conversas / Leads"
        : hasMessages
          ? "Conversas"
          : "Leads";
    const totalCostLabel = hasOnlyPurchases ? "CPA" : "CPL";

    let txt = `*Totais Gerais:*\n`;
    txt += ` Investimento Total: ${fmtBRLWithSymbol(totalCost)}\n`;
    if (snapSummary.conversionResults > 0) {
      txt += ` ${totalResultLabel}: ${snapSummary.conversionResults.toLocaleString("pt-BR")}\n`;
      txt += ` ${totalCostLabel}: ${
        snapSummary.cpaEligible !== null
          ? fmtBRLWithSymbol(snapSummary.cpaEligible)
          : snapSummary.conversionSpend <= 0
            ? "Não calculável (gasto zero)"
            : "Não calculável"
      }\n`;
    } else if (vectorSummary.length === 1) {
      txt += ` ${vectorSummary[0].label}: ${vectorSummary[0].value.toLocaleString("pt-BR")}\n`;
    }
    if (snapSummary.totalPurchaseValue > 0) {
      txt += ` Receita (Compras): ${fmtBRLWithSymbol(snapSummary.totalPurchaseValue)}${
        snapSummary.roasPurchases !== null ? ` (ROAS ${snapSummary.roasPurchases.toFixed(2)}x)` : ""
      }\n`;
    }
    if (vectorSummary.length > 1) {
      txt += ` Resultados por tipo: ${vectorSummary
        .map((e) => `${e.value.toLocaleString("pt-BR")} ${e.label}`)
        .join(" | ")}\n`;
    }
    if (totalLinkClicks > 0) {
      txt += ` Cliques no Link: ${totalLinkClicks.toLocaleString("pt-BR")}`;
      if (totalImps > 0) {
        txt += ` (CTR: ${((totalLinkClicks / totalImps) * 100).toFixed(2)}%)`;
      }
      if (totalAllClicks > totalLinkClicks) {
        txt += ` | Todos: ${totalAllClicks.toLocaleString("pt-BR")}`;
      }
      txt += `\n`;
    }
    if (totalReach > 0) {
      txt += ` Alcance${selected.length > 1 ? " (soma)" : ""}: ${totalReach.toLocaleString("pt-BR")}\n`;
    }
    if (totalImps > 0) txt += ` Impressões Totais: ${totalImps.toLocaleString("pt-BR")}\n`;
    txt += ` Campanhas no Relatório: ${selected.length}\n\n`;
    return txt;
  };

  const buildResultsByType = () => {
    let txt = `*Resultados por Tipo / Objetivo:*\n\n`;
    groupedTypes.forEach((data, type) => {
      const isClick = data.isClick;
      const isReach = data.isReach;
      const cpl = computeUnitCost(
        data.cost,
        data.results,
        isReach ? "REACH" : isClick ? "LINK_CLICKS" : "PURCHASES"
      );

      let resultLabel = `Resultados (${data.unitPlural})`;
      if (isClick) resultLabel = "Cliques no Link";
      if (isReach) resultLabel = "Alcance";

      let costLabel = "Custo por Resultado";
      if (isClick) costLabel = "CPC (Link)";
      else if (isReach) costLabel = "Custo por 1.000 Contas Alcançadas";
      else if (/compras|vendas/i.test(type)) costLabel = "CPA";
      else if (/mensagens|leads|consignado/i.test(type)) costLabel = "CPL";

      const cleanType = type.replace(/^[\p{Emoji_Presentation}\p{Extended_Pictographic}\uFE0F\u200D]+\s*/u, "");
      txt += `*${cleanType}:*\n`;
      txt += ` Investimento: ${fmtBRLWithSymbol(data.cost)}\n`;
      txt += ` ${resultLabel}: ${data.results.toLocaleString("pt-BR")}\n`;
      txt += ` ${costLabel}: ${
        cpl !== null
          ? fmtBRLWithSymbol(cpl)
          : data.cost <= 0 && data.results > 0
            ? "Não calculável (gasto zero)"
            : "Não calculável"
      }\n`;
      if (data.purchaseValue > 0) {
        txt += ` Receita (Compras): ${fmtBRLWithSymbol(data.purchaseValue)}`;
        if (data.cost > 0) txt += ` (ROAS ${(data.purchaseValue / data.cost).toFixed(2)}x)`;
        txt += `\n`;
      }
      if (data.linkClicks > 0 && !isClick) {
        txt += ` Cliques no link: ${data.linkClicks.toLocaleString("pt-BR")}\n`;
      }
      if (data.reach > 0 && !isReach) {
        txt += ` Alcance${selected.length > 1 ? " (soma)" : ""}: ${data.reach.toLocaleString("pt-BR")}\n`;
      }
      if (data.impressions > 0) {
        txt += ` Impressões: ${data.impressions.toLocaleString("pt-BR")}`;
        if (isReach && data.cost > 0) {
          txt += ` (CPM: ${fmtBRLWithSymbol((data.cost / data.impressions) * 1000)})`;
        }
        txt += `\n\n`;
      } else {
        txt += `\n`;
      }
    });
    return txt;
  };

  const buildCampaignDetails = () => {
    let txt = `*Detalhamento de Campanhas:*\n\n`;
    (["google", "meta"] as const).forEach((plat) => {
      const platCampaigns = selected.filter((c) => c.platform === plat);
      if (platCampaigns.length === 0) return;

      const hasMultiplePlatforms = selected.some((c) => c.platform !== plat);
      if (hasMultiplePlatforms) {
        txt += `*${plat === "google" ? "Google Ads" : "Meta Ads"}:*\n\n`;
      }
      platCampaigns.forEach((c) => {
        const ev = classifyMetaEvent({
          campaignName: c.name,
          resultType: c.resultType || c.objective,
          isVehicleContext,
        });
        const isClickObj = ev.category === "LINK_CLICKS" || c.objective.includes("Cliques");
        const isReachObj = ev.category === "REACH" || c.objective.includes("Alcance");
        const linkClk = Number(c.inlineLinkClicks ?? c.clicks ?? 0);
        const resultValue = isClickObj
          ? linkClk
          : isReachObj
            ? c.reach > 0
              ? c.reach
              : c.conversions
            : c.conversions;
        const costPerRes = computeUnitCost(c.cost, resultValue, ev.category);
        const costLabel = isReachObj
          ? "Custo por 1.000 contas alcançadas"
          : ev.category === "PURCHASES"
            ? "CPA"
            : ev.category === "MESSAGES" || ev.category === "LEADS"
              ? "CPL"
              : "Custo/Resultado";

        txt += `*${c.name}:*\n`;
        txt += ` Investimento: ${fmtBRLWithSymbol(c.cost)}\n`;
        txt += ` Resultados: ${resultValue.toLocaleString("pt-BR")} ${ev.unitPlural}\n`;
        txt += ` ${costLabel}: ${
          costPerRes !== null
            ? fmtBRLWithSymbol(costPerRes)
            : c.cost <= 0 && resultValue > 0
              ? "Não calculável (gasto zero)"
              : "Não calculável"
        }\n`;
        if (Number(c.purchaseValue || 0) > 0) {
          const pv = Number(c.purchaseValue || 0);
          txt += ` Receita (Compras): ${fmtBRLWithSymbol(pv)}${
            c.cost > 0 ? ` (ROAS ${(pv / c.cost).toFixed(2)}x)` : ""
          }\n`;
        }
        if (linkClk > 0 && !isClickObj) {
          txt += ` Cliques no link: ${linkClk.toLocaleString("pt-BR")}\n`;
        }
        if (c.reach > 0 && !isReachObj) {
          txt += ` Alcance: ${c.reach.toLocaleString("pt-BR")}\n`;
        }
        if (c.impressions > 0) {
          txt += ` Impressões: ${c.impressions.toLocaleString("pt-BR")}${
            c.cost > 0 ? ` (CPM: ${fmtBRLWithSymbol((c.cost / c.impressions) * 1000)})` : ""
          }\n`;
        }
        txt += `\n`;
      });
    });
    return txt;
  };

  let finalText = buildHeader() + buildTotais();
  if (reportMode === "complete") {
    finalText += buildResultsByType() + buildCampaignDetails();
  } else if (reportMode === "objective") {
    finalText += buildResultsByType();
  } else {
    finalText += buildCampaignDetails();
  }

  return finalText.trim();
}
