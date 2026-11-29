import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState, useEffect, useMemo, useCallback, type ChangeEvent, type DragEvent } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft,
  Upload as UploadIcon,
  Loader2,
  Check,
  CheckCircle2,
  X,
  FileSearch,
  Zap,
  Globe,
  Target,
  ShoppingBag,
  Sparkles,
  Copy,
  Send,
  Smartphone,
  RotateCcw,
  ClipboardPaste,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { toast } from "sonner";
import { extractPrintFn, type ExtractedAccountInfo } from "@/lib/ocr.functions";
import { WhatsAppSendModal } from "@/components/WhatsAppSendModal";
import { getCampaignSelectorResultDisplay } from "@/lib/metricsDomain";
import {
  buildQuickReportMessage,
  detectQuickCampaignObjective,
  fmtBRLWithSymbol,
  getCurrentMonthPeriodLabel,
  postProcessExtractedCampaigns,
  type QuickReportCampaign,
  type QuickReportMode,
} from "@/lib/quickReportBuilder";

export const Route = createFileRoute("/relatorio-rapido")({
  head: () => ({
    meta: [
      { title: "Relatório Rápido por Print — NC Performance Suite" },
      {
        name: "description",
        content:
          "Extraia métricas de prints do Meta Ads ou Google Ads e monte a mensagem pronta para WhatsApp sem precisar de login.",
      },
    ],
  }),
  component: RelatorioRapidoPage,
});

function RelatorioRapidoPage() {
  const extract = useServerFn(extractPrintFn);

  const [selectedPlatform, setSelectedPlatform] = useState<"meta" | "google" | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [base64, setBase64] = useState<string | null>(null);
  const [mime, setMime] = useState<string>("image/png");
  const [isDragging, setIsDragging] = useState(false);
  const [loading, setLoading] = useState(false);

  // Dados extraídos e configuração do relatório (100% em memória — sem banco/Supabase)
  const [campaigns, setCampaigns] = useState<QuickReportCampaign[]>([]);
  const [hasExtracted, setHasExtracted] = useState(false);
  const [detectedPlatform, setDetectedPlatform] = useState<"meta" | "google" | null>(null);
  const [clientName, setClientName] = useState("");
  const [periodText, setPeriodText] = useState(() => getCurrentMonthPeriodLabel());
  const [reportMode, setReportMode] = useState<QuickReportMode>("standard_auto");
  const [salesRevenue, setSalesRevenue] = useState("");
  const [salesOrders, setSalesOrders] = useState("");

  // Mensagem gerada
  const [generatedText, setGeneratedText] = useState("");
  const [isTextManuallyEdited, setIsTextManuallyEdited] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isWhatsAppModalOpen, setIsWhatsAppModalOpen] = useState(false);
  const [showRawTable, setShowRawTable] = useState(false);

  const loadImageFile = useCallback((file: File) => {
    if (!file.type.startsWith("image/")) {
      toast.warning("Envie um arquivo de imagem (PNG, JPG ou WEBP).");
      return;
    }
    setMime(file.type || "image/png");
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      setPreview(result);
      setBase64(result.split(",")[1] ?? "");
      setCampaigns([]);
      setHasExtracted(false);
      setDetectedPlatform(null);
      setGeneratedText("");
      setIsTextManuallyEdited(false);
    };
    reader.readAsDataURL(file);
  }, []);

  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    loadImageFile(file);
  };

  const onDrop = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) loadImageFile(file);
  };

  // Suporte a colar print diretamente com Ctrl+V
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (!selectedPlatform || hasExtracted) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            loadImageFile(file);
            toast.success("Print colado da área de transferência!");
            break;
          }
        }
      }
    };
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [selectedPlatform, hasExtracted, loadImageFile]);

  const runExtraction = async () => {
    if (!base64 || !selectedPlatform) return;
    setLoading(true);
    try {
      const r = await extract({
        data: { imageBase64: base64, mimeType: mime, platform: selectedPlatform },
      });

      const processed = postProcessExtractedCampaigns(r.campaigns ?? [], selectedPlatform);
      const acc = (r as { account_info?: ExtractedAccountInfo }).account_info;

      const resolvedClient = acc?.account_name || "";
      const resolvedPeriod = acc?.period || getCurrentMonthPeriodLabel();

      const isVehicleStore = /veic|veíc|car|auto|moto|repass|multimarc/i.test(resolvedClient);
      const isEcom =
        acc?.detected_mode === "ecommerce_sales" ||
        processed.some(
          (c) =>
            /visualizaç(?:ão|ões)\s+da\s+página|compra|venda|cardapio|cardápio|site/i.test(
              c.result_type || ""
            ) ||
            /site|cardapio|cardápio|cmp\s+de\s+vendas|vendas|compras/i.test(c.name || "")
        );

      const mapped: QuickReportCampaign[] = processed.map((c, index) => ({
        id: `quick-ocr-${index}`,
        name: c.name || "Sem Nome",
        status: c.status,
        cost: Number(c.cost || 0),
        impressions: Number(c.impressions || 0),
        clicks: Number(c.clicks || 0),
        conversions: Number(c.conversions || 0),
        reach: Number(c.reach || 0),
        cpl: c.cpl ?? null,
        cpc: c.cpc ?? null,
        cpm: c.cpm ?? null,
        ctr: c.ctr ?? null,
        resultType: c.result_type || undefined,
        campaignType: c.campaign_type || undefined,
        objective: detectQuickCampaignObjective(c.name, c.result_type, isVehicleStore),
        platform: (r.platform ?? selectedPlatform) as "meta" | "google",
        selected: true,
      }));

      setDetectedPlatform((r.platform ?? selectedPlatform) as "meta" | "google");
      setClientName(resolvedClient);
      setPeriodText(resolvedPeriod);
      setReportMode(isEcom ? "ecommerce_sales" : "standard_auto");
      setCampaigns(mapped);
      setHasExtracted(true);
      setIsTextManuallyEdited(false);

      if (!mapped.length) {
        toast.warning("Nenhuma campanha identificada — tente um print mais nítido.");
      } else {
        toast.success(
          `${mapped.length} campanha(s) extraída(s) via ${
            selectedPlatform === "meta" ? "Meta Ads" : "Google Ads"
          }! Mensagem pronta abaixo.`
        );
      }
    } catch (err: any) {
      toast.error(err?.message ?? "Falha na extração do print.");
    } finally {
      setLoading(false);
    }
  };

  // Monta a mensagem reativamente a qualquer mudança nos campos ou seleção de campanhas
  const autoMessage = useMemo(() => {
    if (!campaigns.length) return "";
    return buildQuickReportMessage({
      campaigns,
      reportMode,
      clientName,
      periodText,
      salesRevenue,
      salesOrders,
    });
  }, [campaigns, reportMode, clientName, periodText, salesRevenue, salesOrders]);

  useEffect(() => {
    if (!isTextManuallyEdited) {
      setGeneratedText(autoMessage);
    }
  }, [autoMessage, isTextManuallyEdited]);

  const resetAll = () => {
    setPreview(null);
    setBase64(null);
    setCampaigns([]);
    setHasExtracted(false);
    setDetectedPlatform(null);
    setSelectedPlatform(null);
    setClientName("");
    setPeriodText(getCurrentMonthPeriodLabel());
    setSalesRevenue("");
    setSalesOrders("");
    setReportMode("standard_auto");
    setGeneratedText("");
    setIsTextManuallyEdited(false);
    setShowRawTable(false);
  };

  const resetImageOnly = () => {
    setPreview(null);
    setBase64(null);
    setCampaigns([]);
    setHasExtracted(false);
    setDetectedPlatform(null);
    setGeneratedText("");
    setIsTextManuallyEdited(false);
  };

  const handleCopy = async () => {
    if (!generatedText) return;
    try {
      await navigator.clipboard.writeText(generatedText);
      setCopied(true);
      toast.success("Mensagem copiada para a área de transferência!");
      setTimeout(() => setCopied(false), 2200);
    } catch {
      toast.error("Não foi possível copiar automaticamente. Selecione o texto e pressione Ctrl+C.");
    }
  };

  const handleToggleSelectAll = (val: boolean) => {
    setCampaigns((prev) => prev.map((c) => ({ ...c, selected: val })));
  };

  const handleToggleSelect = (id: string) => {
    setCampaigns((prev) => prev.map((c) => (c.id === id ? { ...c, selected: !c.selected } : c)));
  };

  const handleUpdateCampaignName = (id: string, name: string) => {
    setCampaigns((prev) => prev.map((c) => (c.id === id ? { ...c, name } : c)));
  };

  const handleUpdateObjective = (id: string, objective: string) => {
    setCampaigns((prev) => prev.map((c) => (c.id === id ? { ...c, objective } : c)));
  };

  const selectedCampaigns = useMemo(() => campaigns.filter((c) => c.selected), [campaigns]);
  const totalCost = useMemo(
    () => selectedCampaigns.reduce((sum, c) => sum + c.cost, 0),
    [selectedCampaigns]
  );
  const totalReach = useMemo(
    () => selectedCampaigns.reduce((sum, c) => sum + c.reach, 0),
    [selectedCampaigns]
  );
  const totalImpressions = useMemo(
    () => selectedCampaigns.reduce((sum, c) => sum + c.impressions, 0),
    [selectedCampaigns]
  );

  const isGoogle = selectedPlatform === "google" || detectedPlatform === "google";

  return (
    <div
      className="min-h-screen bg-[#06060C] text-white selection:bg-red-600/30"
      style={{
        backgroundImage:
          "radial-gradient(circle, rgba(255,255,255,0.045) 1px, transparent 1px)",
        backgroundSize: "28px 28px",
      }}
    >
      {/* Subtle top glow */}
      <div
        className="pointer-events-none fixed inset-x-0 top-0 h-[420px] -z-0"
        style={{
          background:
            "radial-gradient(ellipse at 50% 0%, rgba(220,38,38,0.11) 0%, transparent 70%)",
        }}
      />

      {/* Top Navigation */}
      <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-[#06060C]/90 backdrop-blur-2xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to="/"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] text-white/70 hover:border-red-500/40 hover:bg-red-500/10 hover:text-white transition"
              title="Voltar para a página inicial"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <Link to="/" className="flex items-center gap-2.5 min-w-0">
              <img
                src="/assets/nc-logo.png"
                alt="NC"
                className="h-7 w-auto object-contain drop-shadow-[0_0_12px_rgba(220,38,38,0.35)]"
              />
              <div className="leading-none truncate">
                <div className="font-black text-[13px] tracking-tight uppercase text-white">
                  NC Performance
                </div>
                <div className="text-[9px] font-mono font-bold uppercase tracking-[0.32em] text-red-500 mt-0.5">
                  Relatório Rápido
                </div>
              </div>
            </Link>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 text-[9px] font-black uppercase tracking-[0.2em] text-emerald-400">
              <ShieldCheck className="h-3 w-3" /> Sem Login • Não Salva no Banco
            </span>

            {(preview || hasExtracted) && (
              <button
                onClick={resetAll}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-4 py-2 text-[10px] font-black uppercase tracking-[0.18em] text-white hover:border-red-500/40 hover:bg-red-500/10 transition"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Novo Print
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6 py-10 pb-24 space-y-8">
        {/* Hero Header */}
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="h-6 w-6 rounded-lg bg-red-600/20 border border-red-500/30 flex items-center justify-center">
              <FileSearch className="h-3.5 w-3.5 text-red-500" />
            </div>
            <p className="font-mono text-red-500 font-bold tracking-[0.25em] uppercase text-[10px]">
              Motor OCR Dedicado • Acesso Direto
            </p>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-black tracking-tight text-white">
            Gerador Rápido por{" "}
            <span className="bg-gradient-to-r from-red-500 via-orange-400 to-red-500 bg-clip-text text-transparent">
              Print.
            </span>
          </h1>
          <p className="text-sm text-zinc-400 max-w-2xl leading-relaxed">
            Envie ou cole (<kbd className="rounded bg-white/10 px-1.5 py-0.5 text-[11px] font-mono text-white">Ctrl+V</kbd>) um print do Gerenciador do Meta Ads ou Google Ads.
            Nossa IA lê as campanhas e monta a mensagem pronta para WhatsApp na hora — sem precisar logar e sem salvar dados no sistema.
          </p>
        </section>

        {/* ═══ ETAPA 1: SELETOR DE PLATAFORMA ═══ */}
        {!selectedPlatform && !preview && (
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-4"
          >
            <div className="flex items-center gap-2 ml-1">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-red-600/20 text-red-400 text-[10px] font-black">
                1
              </span>
              <p className="text-[10px] font-black uppercase tracking-widest text-zinc-400">
                Selecione a Plataforma do Print
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Meta Ads */}
              <button
                onClick={() => setSelectedPlatform("meta")}
                className="group relative overflow-hidden rounded-2xl border-2 border-white/10 bg-white/[0.025] p-7 sm:p-8 text-left transition-all hover:border-[#0668E1]/50 hover:bg-[#0668E1]/[0.04] hover:scale-[1.01] active:scale-[0.99]"
              >
                <div className="absolute inset-0 bg-gradient-to-br from-[#0668E1]/10 to-transparent opacity-0 group-hover:opacity-100 transition" />
                <div className="relative z-10 flex flex-col gap-4">
                  <div className="flex items-center gap-3">
                    <div className="h-12 w-12 rounded-xl bg-[#0668E1]/15 flex items-center justify-center border border-[#0668E1]/25 group-hover:bg-[#0668E1]/25 transition">
                      <Target className="h-6 w-6 text-[#3B82F6]" />
                    </div>
                    <div>
                      <h3 className="text-lg font-black text-white tracking-tight">Meta Ads</h3>
                      <p className="text-[10px] font-bold uppercase tracking-widest text-[#3B82F6]">
                        Facebook & Instagram
                      </p>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      Especialista em prints do Gerenciador de Anúncios da Meta. Extrai conversas iniciadas, leads, alcance, impressões e CPL com precisão.
                    </p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {["Conversas", "Leads", "Alcance", "CPL", "Impressões"].map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full bg-[#0668E1]/15 border border-[#0668E1]/25 px-2.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-[#60A5FA]"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </button>

              {/* Google Ads */}
              <button
                onClick={() => setSelectedPlatform("google")}
                className="group relative overflow-hidden rounded-2xl border-2 border-white/10 bg-white/[0.025] p-7 sm:p-8 text-left transition-all hover:border-[#4285F4]/50 hover:bg-[#4285F4]/[0.04] hover:scale-[1.01] active:scale-[0.99]"
              >
                <div className="absolute inset-0 bg-gradient-to-br from-[#4285F4]/10 to-transparent opacity-0 group-hover:opacity-100 transition" />
                <div className="relative z-10 flex flex-col gap-4">
                  <div className="flex items-center gap-3">
                    <div className="h-12 w-12 rounded-xl bg-[#4285F4]/15 flex items-center justify-center border border-[#4285F4]/25 group-hover:bg-[#4285F4]/25 transition">
                      <Globe className="h-6 w-6 text-[#60A5FA]" />
                    </div>
                    <div>
                      <h3 className="text-lg font-black text-white tracking-tight">Google Ads</h3>
                      <p className="text-[10px] font-bold uppercase tracking-widest text-[#60A5FA]">
                        Search, Display & Performance Max
                      </p>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      Especialista em prints do painel Google Ads. Extrai CPC, CPM, CTR, conversões, tipo de campanha e custo total.
                    </p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {["CPC", "CPM", "CTR", "Conversões", "Cliques", "PMax"].map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full bg-[#4285F4]/15 border border-[#4285F4]/25 px-2.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-[#93C5FD]"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </button>
            </div>
          </motion.section>
        )}

        {/* ═══ ETAPA 2: UPLOAD DO PRINT ═══ */}
        {selectedPlatform && !hasExtracted && (
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-2xl border border-white/10 bg-white/[0.03] overflow-hidden shadow-2xl"
          >
            {/* Barra de contexto */}
            <div
              className={`flex items-center justify-between px-6 py-3.5 border-b ${
                isGoogle
                  ? "border-[#4285F4]/20 bg-[#4285F4]/[0.05]"
                  : "border-[#0668E1]/20 bg-[#0668E1]/[0.05]"
              }`}
            >
              <div className="flex items-center gap-3">
                <div
                  className={`h-8 w-8 rounded-lg flex items-center justify-center ${
                    isGoogle ? "bg-[#4285F4]/20" : "bg-[#0668E1]/20"
                  }`}
                >
                  {isGoogle ? (
                    <Globe className="h-4 w-4 text-[#60A5FA]" />
                  ) : (
                    <Target className="h-4 w-4 text-[#3B82F6]" />
                  )}
                </div>
                <div>
                  <p
                    className={`text-xs font-black uppercase tracking-widest ${
                      isGoogle ? "text-[#60A5FA]" : "text-[#3B82F6]"
                    }`}
                  >
                    {isGoogle ? "Motor Google Ads" : "Motor Meta Ads"}
                  </p>
                  <p className="text-[10px] text-zinc-400">
                    Envie ou cole (Ctrl+V) o print da tabela de campanhas
                  </p>
                </div>
              </div>
              <button
                onClick={resetAll}
                className="text-[10px] font-bold text-zinc-400 hover:text-white transition uppercase tracking-widest"
              >
                ← Trocar plataforma
              </button>
            </div>

            <div className="p-6 sm:p-8">
              {!preview ? (
                <label
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={onDrop}
                  className={`group relative flex cursor-pointer flex-col items-center justify-center gap-5 rounded-2xl border-2 border-dashed py-20 px-6 transition ${
                    isDragging
                      ? "border-red-500 bg-red-500/10"
                      : "border-white/15 bg-black/30 hover:border-red-500/50 hover:bg-red-500/[0.03]"
                  }`}
                >
                  <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white/5 border border-white/10 transition group-hover:scale-110 group-hover:bg-red-600 group-hover:border-red-500 group-hover:text-white shadow-lg">
                    <UploadIcon className="h-7 w-7" />
                  </div>
                  <div className="text-center space-y-1.5">
                    <p className="text-lg font-bold text-white">
                      Arraste seu print do {isGoogle ? "Google Ads" : "Meta Ads"} aqui
                    </p>
                    <p className="text-xs text-zinc-400">
                      Clique para selecionar um arquivo ou pressione{" "}
                      <span className="inline-flex items-center gap-1 rounded bg-white/10 px-1.5 py-0.5 font-mono text-[11px] text-white">
                        <ClipboardPaste className="h-3 w-3" /> Ctrl+V
                      </span>{" "}
                      para colar direto da área de transferência
                    </p>
                    <p className="pt-1 text-[10px] text-zinc-500 font-semibold uppercase tracking-wider">
                      PNG, JPG ou WEBP • Alta Resolução Recomendada
                    </p>
                  </div>
                  <input type="file" accept="image/*" onChange={onFile} className="hidden" />
                </label>
              ) : (
                <div className="space-y-6">
                  <div className="relative group overflow-hidden rounded-2xl border border-white/10 bg-black/60 shadow-2xl">
                    <img
                      src={preview}
                      alt="Prévia do print enviado"
                      className="max-h-[480px] w-full object-contain"
                    />
                    <button
                      onClick={resetImageOnly}
                      className="absolute right-4 top-4 rounded-xl bg-black/80 border border-white/15 p-2.5 text-white backdrop-blur hover:bg-red-600 hover:border-red-500 transition"
                      title="Remover imagem e enviar outra"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>

                  <button
                    onClick={runExtraction}
                    disabled={loading}
                    className="group relative w-full overflow-hidden rounded-xl bg-gradient-to-r from-red-600 to-orange-500 p-[1px] transition hover:scale-[1.005] active:scale-[0.99] disabled:opacity-60"
                  >
                    <div className="flex w-full items-center justify-center gap-3 rounded-[11px] bg-[#0B0B12]/90 px-8 py-4 text-sm font-black uppercase tracking-widest text-white group-hover:bg-transparent transition">
                      {loading ? (
                        <>
                          <Loader2 className="h-5 w-5 animate-spin" />
                          Extraindo campanhas via {isGoogle ? "Google Engine" : "Meta Engine"}…
                        </>
                      ) : (
                        <>
                          <Zap className="h-5 w-5 fill-current" />
                          Extrair e Montar Relatório ({isGoogle ? "Google Ads" : "Meta Ads"})
                        </>
                      )}
                    </div>
                  </button>
                </div>
              )}
            </div>
          </motion.section>
        )}

        {/* ═══ ETAPA 3: RESULTADO + MONTADOR DE MENSAGEM PRONTA ═══ */}
        <AnimatePresence>
          {hasExtracted && (
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              className="space-y-6"
            >
              {/* Banner de status da extração */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.03] px-6 py-4">
                <div className="flex items-center gap-3.5">
                  <div className="h-10 w-10 rounded-full bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                    <Check className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="font-display text-lg font-bold text-white flex items-center gap-2 flex-wrap">
                      {campaigns.length} Campanha(s) Extraída(s)
                      <span
                        className={`inline-flex rounded px-2 py-0.5 text-[9px] font-black uppercase tracking-wider ${
                          isGoogle
                            ? "bg-[#4285F4]/20 text-[#60A5FA] border border-[#4285F4]/30"
                            : "bg-red-500/20 text-red-400 border border-red-500/30"
                        }`}
                      >
                        {isGoogle ? "Google Ads" : "Meta Ads"}
                      </span>
                    </h2>
                    <p className="text-[11px] text-zinc-400">
                      Ajuste cliente, período, modelo ou objetivos abaixo — a mensagem atualiza em tempo real.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    onClick={() => setShowRawTable((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2 text-[10px] font-black uppercase tracking-wider text-zinc-300 hover:text-white hover:bg-white/[0.08] transition"
                  >
                    {showRawTable ? (
                      <>
                        Ocultar Tabela OCR <ChevronUp className="h-3.5 w-3.5" />
                      </>
                    ) : (
                      <>
                        Ver Tabela OCR <ChevronDown className="h-3.5 w-3.5" />
                      </>
                    )}
                  </button>
                  <button
                    onClick={resetImageOnly}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2 text-[10px] font-black uppercase tracking-wider text-zinc-300 hover:text-white hover:bg-white/[0.08] transition"
                  >
                    <UploadIcon className="h-3.5 w-3.5" /> Trocar Print
                  </button>
                </div>
              </div>

              {/* Tabela OCR Detalhada (opcional/expansível) */}
              {showRawTable && campaigns.length > 0 && (
                <div className="rounded-2xl border border-white/10 bg-white/[0.025] overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-white/5 bg-white/[0.02] text-left text-[10px] font-black uppercase tracking-widest text-zinc-400">
                          <th className="px-5 py-3.5">Campanha</th>
                          <th className="px-4 py-3.5 text-right">Custo</th>
                          <th className="px-4 py-3.5 text-right">Impressões</th>
                          <th className="px-4 py-3.5 text-right">Cliques</th>
                          {isGoogle ? (
                            <>
                              <th className="px-4 py-3.5 text-right">CPC</th>
                              <th className="px-4 py-3.5 text-right">Conversões</th>
                              <th className="px-5 py-3.5 text-right text-red-400">Custo/Conv</th>
                            </>
                          ) : (
                            <>
                              <th className="px-4 py-3.5 text-right">Alcance</th>
                              <th className="px-4 py-3.5 text-right">Resultado</th>
                              <th className="px-5 py-3.5 text-right text-red-400">CPL/CPA</th>
                            </>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {campaigns.map((c) => (
                          <tr key={c.id} className="hover:bg-white/[0.02]">
                            <td className="px-5 py-3 text-xs font-bold text-white">{c.name}</td>
                            <td className="px-4 py-3 text-right font-mono text-xs">{fmtBRLWithSymbol(c.cost)}</td>
                            <td className="px-4 py-3 text-right font-mono text-xs text-zinc-400">
                              {c.impressions.toLocaleString("pt-BR")}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-xs text-zinc-400">
                              {c.clicks.toLocaleString("pt-BR")}
                            </td>
                            {isGoogle ? (
                              <>
                                <td className="px-4 py-3 text-right font-mono text-xs text-zinc-400">
                                  {c.cpc != null ? fmtBRLWithSymbol(c.cpc) : "—"}
                                </td>
                                <td className="px-4 py-3 text-right font-mono text-xs font-bold text-white">
                                  {c.conversions.toLocaleString("pt-BR")}
                                </td>
                                <td className="px-5 py-3 text-right font-mono text-xs font-black text-red-400">
                                  {c.cpl != null
                                    ? fmtBRLWithSymbol(c.cpl)
                                    : c.conversions > 0 && c.cost > 0
                                      ? fmtBRLWithSymbol(c.cost / c.conversions)
                                      : "—"}
                                </td>
                              </>
                            ) : (
                              <>
                                <td className="px-4 py-3 text-right font-mono text-xs text-zinc-400">
                                  {c.reach.toLocaleString("pt-BR")}
                                </td>
                                <td className="px-4 py-3 text-right font-mono text-xs font-bold text-white">
                                  {c.conversions.toLocaleString("pt-BR")}
                                  {c.resultType && (
                                    <span className="block text-[8px] font-bold uppercase text-zinc-500">
                                      {c.resultType}
                                    </span>
                                  )}
                                </td>
                                <td className="px-5 py-3 text-right font-mono text-xs font-black text-red-400">
                                  {c.cpl != null
                                    ? fmtBRLWithSymbol(c.cpl)
                                    : c.conversions > 0 && c.cost > 0
                                      ? fmtBRLWithSymbol(c.cost / c.conversions)
                                      : "—"}
                                </td>
                              </>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {campaigns.length === 0 ? (
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-10 text-center space-y-4">
                  <p className="text-base font-bold text-white">
                    Nenhuma campanha foi detectada neste print.
                  </p>
                  <p className="text-xs text-zinc-400 max-w-md mx-auto">
                    Verifique se escolheu a plataforma correta ({isGoogle ? "Google Ads" : "Meta Ads"}) e envie uma captura nítida mostrando as colunas de nome, custo e resultados.
                  </p>
                  <button
                    onClick={resetImageOnly}
                    className="inline-flex items-center gap-2 rounded-full bg-red-600 px-6 py-2.5 text-xs font-black uppercase tracking-widest text-white hover:bg-red-500 transition"
                  >
                    Enviar Outro Print
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  {/* COLUNA ESQUERDA: Parâmetros + Lista de Campanhas */}
                  <div className="lg:col-span-7 space-y-6">
                    {/* Card 1: Parâmetros */}
                    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 sm:p-6 space-y-5">
                      <div className="flex items-center gap-2.5 border-b border-white/5 pb-3">
                        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-red-600/20 text-red-400 text-[10px] font-black">
                          1
                        </span>
                        <div>
                          <h3 className="text-xs font-black uppercase tracking-widest text-white">
                            Parâmetros da Mensagem
                          </h3>
                          <p className="text-[10px] text-zinc-400">
                            Defina loja, período e formato do relatório.
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <label className="text-[10px] font-black uppercase tracking-widest text-zinc-400 block ml-1">
                            Loja / Nome do Cliente
                          </label>
                          <input
                            value={clientName}
                            onChange={(e) => setClientName(e.target.value)}
                            placeholder="Ex: LumaCar"
                            className="w-full rounded-xl border border-white/10 bg-black/50 px-3.5 py-2.5 text-sm font-bold text-white placeholder:text-zinc-600 focus:outline-none focus:border-red-500/60"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-[10px] font-black uppercase tracking-widest text-zinc-400 block ml-1">
                            Período do Relatório
                          </label>
                          <input
                            value={periodText}
                            onChange={(e) => setPeriodText(e.target.value)}
                            placeholder="Ex: NOVEMBRO 2026"
                            className="w-full rounded-xl border border-white/10 bg-black/50 px-3.5 py-2.5 text-sm font-bold text-white placeholder:text-zinc-600 focus:outline-none focus:border-red-500/60"
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-zinc-400 block ml-1">
                          Modelo do Relatório
                        </label>
                        <select
                          value={reportMode}
                          onChange={(e) => setReportMode(e.target.value as QuickReportMode)}
                          className="w-full rounded-xl border border-white/10 bg-[#0D0D15] px-3.5 py-2.5 text-sm font-bold text-white focus:outline-none focus:border-red-500/60"
                        >
                          <option value="standard_auto">
                            ⭐ Padrão NC (Veículos / Leads / Consignado)
                          </option>
                          <option value="ecommerce_sales">
                            🍕 Vendas / Cardápio / E-commerce (Site & Pedidos)
                          </option>
                          <option value="complete">
                            📊 Completo Analítico (Tipo + Detalhe)
                          </option>
                          <option value="objective">🎯 Apenas por Tipo / Objetivo</option>
                          <option value="campaigns">📌 Apenas Métrica de Campanhas</option>
                        </select>
                      </div>

                      {/* Campos extras para Modo E-commerce / Cardápio / Delivery */}
                      {reportMode === "ecommerce_sales" && (
                        <div className="rounded-xl border border-red-500/25 bg-red-500/[0.04] p-4 space-y-3">
                          <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-white">
                            <ShoppingBag className="h-3.5 w-3.5 text-red-400" />
                            Fechamento do Site / Cardápio
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="text-[9px] font-black uppercase tracking-widest text-emerald-400 block mb-1">
                                Faturamento Líquido (R$)
                              </label>
                              <input
                                value={salesRevenue}
                                onChange={(e) => setSalesRevenue(e.target.value)}
                                placeholder="Ex: 25.538,08"
                                className="w-full rounded-lg border border-emerald-500/30 bg-emerald-950/25 px-3 py-2 text-xs font-mono font-bold text-emerald-300 focus:outline-none focus:border-emerald-400"
                              />
                            </div>
                            <div>
                              <label className="text-[9px] font-black uppercase tracking-widest text-red-400 block mb-1">
                                Pedidos Finalizados
                              </label>
                              <input
                                value={salesOrders}
                                onChange={(e) => setSalesOrders(e.target.value)}
                                placeholder="Ex: 244"
                                className="w-full rounded-lg border border-red-500/30 bg-red-950/25 px-3 py-2 text-xs font-mono font-bold text-white focus:outline-none focus:border-red-400"
                              />
                            </div>
                          </div>
                          {(() => {
                            const visits = selectedCampaigns
                              .filter((c) =>
                                /visualizaç|site|cardapio|cardápio|página|cliques/i.test(
                                  `${c.objective} ${c.resultType || ""} ${c.name}`
                                )
                              )
                              .reduce((s, c) => s + (c.conversions || c.clicks || 0), 0);
                            const orders =
                              Number(salesOrders.replace(/\./g, "").replace(",", ".")) || 0;
                            const taxa =
                              visits > 0 && orders > 0
                                ? ((orders / visits) * 100).toFixed(2).replace(".", ",")
                                : "0,00";
                            return (
                              <div className="flex items-center justify-between flex-wrap gap-2 rounded-lg bg-black/40 border border-white/10 px-3 py-2 text-[11px]">
                                <span className="flex items-center gap-1.5 text-zinc-400">
                                  <Sparkles className="h-3.5 w-3.5 text-red-400" />
                                  {orders} pedidos ÷ {visits} visualizações × 100
                                </span>
                                <span className="font-mono font-black text-red-400">
                                  Taxa: {taxa}%
                                </span>
                              </div>
                            );
                          })()}
                        </div>
                      )}
                    </div>

                    {/* Card 2: Lista de Campanhas */}
                    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 sm:p-6 space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/5 pb-3">
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-red-600/20 text-red-400 text-[10px] font-black">
                            2
                          </span>
                          <div>
                            <h3 className="text-xs font-black uppercase tracking-widest text-white flex items-center gap-2">
                              Campanhas no Relatório
                              <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-mono text-zinc-300">
                                {selectedCampaigns.length}/{campaigns.length}
                              </span>
                            </h3>
                            <p className="text-[10px] text-zinc-400">
                              Marque as campanhas, edite o nome ou ajuste o objetivo.
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => handleToggleSelectAll(true)}
                            className="rounded-lg bg-white/5 border border-white/10 px-2.5 py-1 text-[9px] font-black uppercase text-white hover:bg-white/10 transition"
                          >
                            Marcar Todas
                          </button>
                          <button
                            onClick={() => handleToggleSelectAll(false)}
                            className="rounded-lg bg-white/5 border border-white/10 px-2.5 py-1 text-[9px] font-black uppercase text-zinc-400 hover:bg-white/10 hover:text-white transition"
                          >
                            Limpar
                          </button>
                        </div>
                      </div>

                      <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
                        {campaigns.map((c) => {
                          const selectorDisplay = getCampaignSelectorResultDisplay({
                            id: c.id,
                            name: c.name,
                            resultType: c.resultType || c.objective,
                            cost: c.cost,
                            conversions: c.conversions,
                            clicks: c.clicks,
                            impressions: c.impressions,
                            reach: c.reach,
                          });
                          return (
                            <div
                              key={c.id}
                              className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl border transition ${
                                c.selected
                                  ? "bg-red-500/[0.04] border-red-500/25"
                                  : "bg-black/30 border-white/5 opacity-60"
                              }`}
                            >
                              <div className="flex items-center gap-3 flex-1 min-w-0">
                                <button
                                  onClick={() => handleToggleSelect(c.id)}
                                  className={`h-5 w-5 rounded border-2 flex items-center justify-center transition shrink-0 ${
                                    c.selected
                                      ? "bg-red-600 border-red-600 text-white"
                                      : "border-white/20 hover:border-red-500/60"
                                  }`}
                                  title={c.selected ? "Remover do relatório" : "Incluir no relatório"}
                                >
                                  {c.selected && <CheckCircle2 className="h-3.5 w-3.5 stroke-[3]" />}
                                </button>
                                <div className="flex-1 min-w-0">
                                  <input
                                    type="text"
                                    value={c.name}
                                    onChange={(e) => handleUpdateCampaignName(c.id, e.target.value)}
                                    className="w-full text-xs font-bold text-white bg-transparent hover:bg-white/5 focus:bg-black/70 border border-transparent hover:border-white/10 focus:border-red-500/50 rounded-lg px-2 py-1 focus:outline-none transition"
                                  />
                                  <p className="text-[10px] text-zinc-400 font-mono mt-0.5 px-2">
                                    {selectorDisplay.summaryText}
                                  </p>
                                </div>
                              </div>

                              <select
                                value={c.objective}
                                onChange={(e) => handleUpdateObjective(c.id, e.target.value)}
                                className="rounded-lg border border-white/10 bg-[#0D0D15] px-2.5 py-2 text-[10px] font-bold text-white focus:outline-none focus:border-red-500/50 w-full sm:w-44 shrink-0"
                              >
                                <optgroup label="🚗 Veículos / Leads">
                                  <option value="🚗 Mensagens nos veículos">🚗 Mensagens nos veículos</option>
                                  <option value="🚗 Consignado">🚗 Campanha de Consignado</option>
                                  <option value="💬 Mensagens">💬 Mensagens / WhatsApp</option>
                                  <option value="📧 Cadastros / Leads">📧 Cadastros / Leads</option>
                                </optgroup>
                                <optgroup label="📱 Perfil / Tráfego">
                                  <option value="📱 Visitas ao Perfil">📱 Visitas ao Perfil</option>
                                  <option value="👆 Cliques no Link">👆 Cliques no Link</option>
                                  <option value="🌐 Visualizações na Página">🌐 Visualizações na Página</option>
                                </optgroup>
                                <optgroup label="🛒 Vendas / Cardápio">
                                  <option value="💳 Conversões / Compras">💳 Conversões / Compras</option>
                                </optgroup>
                                <optgroup label="👁️ Alcance / Topo">
                                  <option value="👁️ Alcance e Impressões">👁️ Alcance e Impressões</option>
                                  <option value="▶️ Thru-Play">▶️ Thru-Play (Vídeo)</option>
                                  <option value="🔥 Engajamento">🔥 Engajamento</option>
                                  <option value="🎯 Outros">🎯 Outros</option>
                                </optgroup>
                              </select>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* COLUNA DIREITA: Mensagem Pronta (Sticky) */}
                  <div className="lg:col-span-5 lg:sticky lg:top-20 space-y-4">
                    {/* Mini KPIs */}
                    <div className="grid grid-cols-3 gap-2.5">
                      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                        <p className="text-[9px] font-black uppercase tracking-wider text-zinc-400">
                          Investido
                        </p>
                        <p className="text-sm font-mono font-black text-red-400 mt-0.5 truncate">
                          {fmtBRLWithSymbol(totalCost)}
                        </p>
                      </div>
                      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                        <p className="text-[9px] font-black uppercase tracking-wider text-zinc-400">
                          Alcance
                        </p>
                        <p className="text-sm font-mono font-black text-white mt-0.5 truncate">
                          {totalReach > 0 ? totalReach.toLocaleString("pt-BR") : "—"}
                        </p>
                      </div>
                      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                        <p className="text-[9px] font-black uppercase tracking-wider text-zinc-400">
                          Impressões
                        </p>
                        <p className="text-sm font-mono font-black text-white mt-0.5 truncate">
                          {totalImpressions > 0 ? totalImpressions.toLocaleString("pt-BR") : "—"}
                        </p>
                      </div>
                    </div>

                    {/* Caixa da Mensagem Pronta */}
                    <div className="rounded-2xl border border-red-500/25 bg-white/[0.03] p-5 space-y-4 shadow-2xl">
                      <div className="flex items-center justify-between gap-2 border-b border-white/5 pb-3">
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400 text-[10px] font-black">
                            3
                          </span>
                          <div>
                            <h3 className="text-xs font-black uppercase tracking-widest text-white flex items-center gap-1.5">
                              <Smartphone className="h-3.5 w-3.5 text-emerald-400" />
                              Mensagem Pronta
                            </h3>
                            <p className="text-[10px] text-zinc-400">
                              Formatada para WhatsApp • Editável
                            </p>
                          </div>
                        </div>

                        {isTextManuallyEdited && (
                          <button
                            type="button"
                            onClick={() => {
                              setIsTextManuallyEdited(false);
                              setGeneratedText(autoMessage);
                              toast.info("Mensagem restaurada automaticamente.");
                            }}
                            className="rounded-lg bg-amber-500/15 border border-amber-500/30 px-2.5 py-1 text-[9px] font-black uppercase tracking-wider text-amber-300 hover:bg-amber-500/25 transition"
                          >
                            Regenerar
                          </button>
                        )}
                      </div>

                      {isTextManuallyEdited && (
                        <p className="text-[10px] text-amber-400 font-semibold">
                          Edição manual ativa — clique em “Regenerar” para sincronizar novamente com os campos.
                        </p>
                      )}

                      <textarea
                        value={generatedText}
                        onChange={(e) => {
                          setIsTextManuallyEdited(true);
                          setGeneratedText(e.target.value);
                        }}
                        rows={17}
                        placeholder="Selecione ao menos uma campanha para montar a mensagem..."
                        className="w-full rounded-xl border border-white/10 bg-black/60 p-4 text-xs font-mono text-emerald-400 placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500/50 resize-y whitespace-pre leading-relaxed"
                      />

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <button
                          onClick={handleCopy}
                          disabled={!generatedText}
                          className="flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-4 py-3 text-xs font-black uppercase tracking-wider text-white hover:bg-white/[0.12] transition active:scale-[0.98] disabled:opacity-40"
                        >
                          {copied ? (
                            <>
                              <CheckCircle2 className="h-4 w-4 text-emerald-400" /> Copiado!
                            </>
                          ) : (
                            <>
                              <Copy className="h-4 w-4" /> Copiar Mensagem
                            </>
                          )}
                        </button>
                        <button
                          onClick={() => {
                            if (!generatedText) {
                              toast.warning("Selecione pelo menos uma campanha.");
                              return;
                            }
                            setIsWhatsAppModalOpen(true);
                          }}
                          disabled={!generatedText}
                          className="flex items-center justify-center gap-2 rounded-xl bg-[#25D366] hover:bg-[#20ba59] px-4 py-3 text-xs font-black uppercase tracking-wider text-black transition hover:scale-[1.01] active:scale-[0.98] disabled:opacity-40"
                        >
                          <Send className="h-4 w-4 fill-current" /> Enviar WhatsApp
                        </button>
                      </div>

                      <p className="text-[10px] text-zinc-500 text-center leading-relaxed">
                        Modo rápido sem login: nada é salvo no banco de dados. Copie ou envie diretamente pelo WhatsApp.
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <WhatsAppSendModal
        isOpen={isWhatsAppModalOpen}
        onClose={() => setIsWhatsAppModalOpen(false)}
        reportText={generatedText}
        storeName={clientName}
      />
    </div>
  );
}
