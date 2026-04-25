import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity, Cpu, Database, Download, Eye, EyeOff, FileDown,
  Pause, Play, RotateCcw, SkipForward, Sparkles, StepForward, Zap,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { MatrixInput } from "@/components/MatrixInput";
import { ResourceCharts } from "@/components/ResourceCharts";
import { DeadlockScene3D } from "@/components/DeadlockScene3D";
import { ResultPanel } from "@/components/ResultPanel";
import { TraversalLog } from "@/components/TraversalLog";
import { StatusBadge } from "@/components/StatusBadge";
import { BankersPanel } from "@/components/BankersPanel";
import { ExplainPanel } from "@/components/ExplainPanel";

import {
  bankersSafeSequence, detectDeadlockWithSteps, inferAvailable,
  makeMatrix, resizeMatrix, SAMPLES,
  type BankersResult, type DfsStep, type Matrix,
} from "@/lib/deadlock";
import { exportReport } from "@/lib/exportPdf";

type Mode = "deadlock" | "bankers";

const Index = () => {
  /* ---------------- State ---------------- */
  const [mode, setMode] = useState<Mode>("deadlock");
  const [explainMode, setExplainMode] = useState(false);
  const [numProcesses, setNumProcesses] = useState(3);
  const [numResources, setNumResources] = useState(3);
  const [allocation, setAllocation] = useState<Matrix>(SAMPLES.deadlock.allocation);
  const [request, setRequest] = useState<Matrix>(SAMPLES.deadlock.request);

  // Live (debounced) detection used for status badge & charts
  const [liveResult, setLiveResult] = useState<{
    hasDeadlock: boolean;
    cycle: number[];
    involvedProcesses: Set<number>;
    steps: DfsStep[];
  } | null>(null);
  const [analyzing, setAnalyzing] = useState(false);

  // Banker's
  const [bankersResult, setBankersResult] = useState<BankersResult | null>(null);

  // Step animation
  const [steps, setSteps] = useState<DfsStep[]>([]);
  const [stepIdx, setStepIdx] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [selectedProcess, setSelectedProcess] = useState<number | null>(null);

  /* ---------------- Debounced live detection ---------------- */
  useEffect(() => {
    setAnalyzing(true);
    const t = setTimeout(() => {
      const r = detectDeadlockWithSteps(allocation, request);
      setLiveResult({
        hasDeadlock: r.hasDeadlock,
        cycle: r.cycle,
        involvedProcesses: r.involvedProcesses,
        steps: r.steps,
      });
      setAnalyzing(false);
    }, 250);
    return () => clearTimeout(t);
  }, [allocation, request]);

  /* ---------------- Step playback ---------------- */
  useEffect(() => {
    if (!playing || steps.length === 0) return;
    if (stepIdx >= steps.length - 1) {
      setPlaying(false);
      return;
    }
    const id = setTimeout(() => setStepIdx((i) => i + 1), 700);
    return () => clearTimeout(id);
  }, [playing, stepIdx, steps.length]);

  /* ---------------- Derived values ---------------- */
  const currentStep = steps[stepIdx];
  const visitingSet = useMemo(
    () => new Set<number>(currentStep?.visiting ?? []),
    [currentStep]
  );
  const activeProcess = currentStep?.node ?? null;
  const activeEdge = currentStep?.kind === "visit-edge" || currentStep?.kind === "cycle-found"
    ? { from: currentStep.node, to: currentStep.target! }
    : null;

  // For node colors during/after run: prefer step cycle once shown
  const involved = useMemo(() => {
    if (currentStep?.cycle) return new Set<number>(currentStep.cycle);
    if (stepIdx >= steps.length - 1 && liveResult) return liveResult.involvedProcesses;
    return new Set<number>();
  }, [currentStep, stepIdx, steps.length, liveResult]);

  const showDeadlockHighlight = mode === "deadlock" && (liveResult?.hasDeadlock ?? false) &&
    (stepIdx === -1 || stepIdx >= steps.length - 1 || !!currentStep?.cycle);

  /* ---------------- Handlers ---------------- */
  const handleDimChange = (p: number, r: number) => {
    const np = Math.max(1, Math.min(8, p));
    const nr = Math.max(1, Math.min(8, r));
    setNumProcesses(np);
    setNumResources(nr);
    setAllocation((prev) => resizeMatrix(prev, np, nr));
    setRequest((prev) => resizeMatrix(prev, np, nr));
    resetSimulation();
  };

  const loadSample = (key: keyof typeof SAMPLES) => {
    const s = SAMPLES[key];
    setAllocation(s.allocation.map((r) => [...r]));
    setRequest(s.request.map((r) => [...r]));
    setNumProcesses(s.allocation.length);
    setNumResources(s.allocation[0].length);
    resetSimulation();
    toast.success(`Loaded: ${s.label}`);
  };

  const reset = () => {
    setAllocation(makeMatrix(numProcesses, numResources));
    setRequest(makeMatrix(numProcesses, numResources));
    resetSimulation();
    toast("Matrices cleared");
  };

  const resetSimulation = () => {
    setSteps([]);
    setStepIdx(-1);
    setPlaying(false);
    setBankersResult(null);
  };

  const runDetection = () => {
    if (mode === "deadlock") {
      const r = detectDeadlockWithSteps(allocation, request);
      setSteps(r.steps);
      setStepIdx(0);
      setPlaying(true);
      setBankersResult(null);
      if (r.hasDeadlock) {
        toast.error("Deadlock detected!", {
          description: `Cycle: ${r.cycle.map((p) => `P${p}`).join(" → ")}`,
        });
      } else {
        toast.success("System is in a safe state. No cycle found.");
      }
    } else {
      const available = inferAvailable(allocation, request);
      const b = bankersSafeSequence(allocation, request, available);
      setBankersResult(b);
      setSteps([]);
      setStepIdx(-1);
      if (b.safe) {
        toast.success("Safe sequence found!", {
          description: b.sequence.map((p) => `P${p}`).join(" → "),
        });
      } else {
        toast.error("No safe sequence — system can deadlock.");
      }
    }
  };

  const stepForward = () => {
    if (steps.length === 0) {
      runDetection();
      return;
    }
    setStepIdx((i) => Math.min(i + 1, steps.length - 1));
    setPlaying(false);
  };

  const skipToEnd = () => {
    setStepIdx(steps.length - 1);
    setPlaying(false);
  };

  /* ---------------- PDF export ---------------- */
  const sceneWrapperRef = useRef<HTMLDivElement>(null);

  const onExport = async () => {
    toast("Generating PDF report…");
    const canvas = sceneWrapperRef.current?.querySelector("canvas") as HTMLCanvasElement | null;
    await exportReport({
      mode,
      allocation,
      request,
      detection: liveResult
        ? { ...liveResult, waitForGraph: [] }
        : null,
      bankers: bankersResult,
      graphCanvas: canvas,
    });
    toast.success("Report downloaded.");
  };

  /* ---------------- Render ---------------- */
  return (
    <TooltipProvider delayDuration={150}>
      <main className="relative min-h-screen overflow-hidden">
        <div className="pointer-events-none absolute -top-40 -left-40 w-[480px] h-[480px] rounded-full bg-primary/15 blur-[120px]" />
        <div className="pointer-events-none absolute top-40 -right-40 w-[480px] h-[480px] rounded-full bg-secondary/15 blur-[120px]" />

        <div className="container relative z-10 py-8 sm:py-12">
          {/* Header */}
          <header className="mb-8 text-center animate-slide-up">
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full glass mb-5">
              <Activity className="w-4 h-4 text-primary animate-pulse" />
              <span className="font-mono text-xs tracking-widest text-muted-foreground">
                OS.SCHEDULER // DIAGNOSTIC v2.0
              </span>
            </div>
            <h1 className="font-display font-extrabold text-4xl sm:text-6xl tracking-tight mb-3">
              <span className="bg-gradient-primary bg-clip-text text-transparent">
                Deadlock
              </span>{" "}
              <span className="neon-text">Detection</span>
            </h1>
            <p className="text-muted-foreground max-w-2xl mx-auto text-base sm:text-lg">
              Build allocation graphs, animate DFS traversal, and toggle into Banker's
              algorithm to find safe sequences — all in real time.
            </p>
          </header>

          {/* Mode + status bar */}
          <section className="glass-strong rounded-2xl p-4 sm:p-5 mb-6 animate-slide-up flex flex-wrap items-center gap-4">
            <Tabs value={mode} onValueChange={(v) => { setMode(v as Mode); resetSimulation(); }}>
              <TabsList className="bg-background/40 border border-border">
                <TabsTrigger value="deadlock" className="data-[state=active]:bg-primary/20 data-[state=active]:text-primary">
                  <Zap className="w-3.5 h-3.5 mr-1.5" /> Deadlock Detection
                </TabsTrigger>
                <TabsTrigger value="bankers" className="data-[state=active]:bg-accent/20 data-[state=active]:text-accent">
                  <Sparkles className="w-3.5 h-3.5 mr-1.5" /> Banker's Algorithm
                </TabsTrigger>
              </TabsList>
            </Tabs>

            <StatusBadge
              hasDeadlock={mode === "deadlock" ? liveResult?.hasDeadlock ?? null : bankersResult ? !bankersResult.safe : null}
              loading={analyzing && mode === "deadlock"}
            />

            <div className="ml-auto flex items-center gap-3">
              <label className="flex items-center gap-2 text-xs font-mono text-muted-foreground cursor-pointer">
                {explainMode ? <Eye className="w-4 h-4 text-accent" /> : <EyeOff className="w-4 h-4" />}
                Explain Mode
                <Switch checked={explainMode} onCheckedChange={setExplainMode} />
              </label>
              <Button variant="outline" size="sm" onClick={onExport} className="border-accent/40 hover:border-accent hover:text-accent">
                <FileDown className="w-4 h-4 mr-1.5" /> Export PDF
              </Button>
            </div>
          </section>

          {/* Controls */}
          <section className="glass-strong rounded-2xl p-5 sm:p-6 mb-8 animate-slide-up">
            <div className="flex flex-wrap items-end gap-4 sm:gap-6">
              <div className="flex items-center gap-3">
                <Cpu className="w-5 h-5 text-primary" />
                <div>
                  <Label htmlFor="processes" className="text-xs uppercase tracking-widest text-muted-foreground">Processes</Label>
                  <Input id="processes" type="number" min={1} max={8} value={numProcesses}
                    onChange={(e) => handleDimChange(parseInt(e.target.value || "1", 10), numResources)}
                    className="w-20 mt-1 font-mono" />
                </div>
              </div>

              <div className="flex items-center gap-3">
                <Database className="w-5 h-5 text-secondary" />
                <div>
                  <Label htmlFor="resources" className="text-xs uppercase tracking-widest text-muted-foreground">Resources</Label>
                  <Input id="resources" type="number" min={1} max={8} value={numResources}
                    onChange={(e) => handleDimChange(numProcesses, parseInt(e.target.value || "1", 10))}
                    className="w-20 mt-1 font-mono" />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 ml-auto">
                <Button variant="outline" size="sm" onClick={() => loadSample("deadlock")}
                  className="border-destructive/40 hover:border-destructive hover:text-destructive hover:shadow-glow-danger transition-smooth">
                  <Sparkles className="w-4 h-4 mr-1.5" /> Sample: Deadlock
                </Button>
                <Button variant="outline" size="sm" onClick={() => loadSample("safe")}
                  className="border-success/40 hover:border-success hover:text-success hover:shadow-glow-success transition-smooth">
                  <Sparkles className="w-4 h-4 mr-1.5" /> Sample: Safe
                </Button>
                <Button variant="outline" size="sm" onClick={reset} className="hover:border-primary/60">
                  <RotateCcw className="w-4 h-4 mr-1.5" /> Reset
                </Button>
                <Button size="sm" onClick={runDetection}
                  className="bg-gradient-primary text-primary-foreground font-bold shadow-glow-primary hover:opacity-95 hover:scale-[1.03] transition-smooth">
                  <Play className="w-4 h-4 mr-1.5" /> Run {mode === "bankers" ? "Banker's" : "Detection"}
                </Button>
              </div>
            </div>

            {/* Simulation controls — only meaningful for deadlock mode */}
            {mode === "deadlock" && steps.length > 0 && (
              <div className="mt-4 pt-4 border-t border-border flex flex-wrap items-center gap-2">
                <span className="text-xs font-mono uppercase tracking-widest text-muted-foreground mr-2">
                  Simulation
                </span>
                <Button size="sm" variant="outline" onClick={() => setPlaying((p) => !p)} className="border-accent/40 hover:text-accent">
                  {playing ? <><Pause className="w-4 h-4 mr-1.5" />Pause</> : <><Play className="w-4 h-4 mr-1.5" />Play</>}
                </Button>
                <Button size="sm" variant="outline" onClick={stepForward}>
                  <StepForward className="w-4 h-4 mr-1.5" /> Step
                </Button>
                <Button size="sm" variant="outline" onClick={skipToEnd}>
                  <SkipForward className="w-4 h-4 mr-1.5" /> Skip
                </Button>
                <span className="ml-2 text-xs font-mono text-muted-foreground">
                  Step {Math.min(stepIdx + 1, steps.length)} / {steps.length}
                </span>
              </div>
            )}
          </section>

          {/* Explain mode */}
          {explainMode && (
            <section className="mb-6">
              <ExplainPanel
                result={liveResult ? { ...liveResult, waitForGraph: [] } : null}
                numProcesses={numProcesses}
                numResources={numResources}
              />
            </section>
          )}

          {/* Matrices */}
          <section className="grid gap-5 lg:grid-cols-2 mb-8">
            <MatrixInput
              title="Allocation Matrix"
              description="Allocation[i][j] = units of resource Rj currently held by process Pi."
              matrix={allocation}
              onChange={setAllocation}
              highlightRows={involved}
              accent="primary"
            />
            <MatrixInput
              title={mode === "bankers" ? "Need Matrix" : "Request Matrix"}
              description={mode === "bankers"
                ? "In Banker's mode this is treated as the Need matrix (Max − Allocation)."
                : "Request[i][j] = units of resource Rj that process Pi is waiting for."}
              matrix={request}
              onChange={setRequest}
              highlightRows={involved}
              accent="secondary"
            />
          </section>

          {/* Result panel */}
          <section className="mb-8">
            {mode === "deadlock" ? (
              <ResultPanel
                result={liveResult ? { ...liveResult, waitForGraph: [] } : null}
              />
            ) : (
              <BankersPanel result={bankersResult} />
            )}
          </section>

          {/* 3D + log side-by-side */}
          <section className="grid gap-5 lg:grid-cols-3 mb-8">
            <div className="lg:col-span-2 glass-strong rounded-2xl p-4 sm:p-5 relative scanlines" ref={sceneWrapperRef}>
              <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
                <h3 className="font-display font-bold text-lg">
                  <span className="neon-text">Resource Allocation Graph</span>{" "}
                  <span className="text-muted-foreground text-sm font-mono">// 3D · interactive</span>
                </h3>
                <div className="hidden sm:flex items-center gap-3 text-xs font-mono text-muted-foreground flex-wrap">
                  <Legend color="bg-primary shadow-glow-primary" label="Process" rounded />
                  <Legend color="bg-secondary shadow-glow-secondary" label="Resource" />
                  <Legend color="bg-[hsl(50_100%_60%)]" label="Visiting" rounded />
                  {showDeadlockHighlight && <Legend color="bg-destructive shadow-glow-danger" label="Cycle" rounded pulse />}
                </div>
              </div>
              <DeadlockScene3D
                allocation={allocation}
                request={request}
                involvedProcesses={involved}
                hasDeadlock={showDeadlockHighlight}
                activeProcess={activeProcess}
                activeEdge={activeEdge}
                visitingProcesses={visitingSet}
                selectedProcess={selectedProcess}
                onSelectProcess={setSelectedProcess}
              />
            </div>
            <TraversalLog steps={steps} currentStep={stepIdx} />
          </section>

          {/* Charts */}
          <section className="mb-12">
            <ResourceCharts allocation={allocation} request={request} />
          </section>

          <footer className="text-center text-xs font-mono text-muted-foreground">
            // React · Three.js · Recharts · jsPDF — DFS Wait-For + Banker's safety
          </footer>
        </div>
      </main>
    </TooltipProvider>
  );
};

const Legend = ({ color, label, rounded, pulse }: { color: string; label: string; rounded?: boolean; pulse?: boolean }) => (
  <span className="flex items-center gap-1.5">
    <span className={`w-3 h-3 ${rounded ? "rounded-full" : ""} ${color} ${pulse ? "animate-pulse" : ""}`} />
    {label}
  </span>
);

export default Index;
