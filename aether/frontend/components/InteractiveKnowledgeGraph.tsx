"use client";
/**
 * AETHER — Interactive Knowledge Graph
 * Custom HTML5 Canvas-based 2D force-directed layout.
 * Features drag-and-drop, node hover tooltips, and animated flow particles.
 * High-performance, zero dependencies, React 19/Next 16 safe.
 */
import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { MapPin, Search, ZoomIn, ZoomOut, RotateCcw } from "lucide-react";

interface InteractiveKnowledgeGraphProps {
  wardId: number;
  city?: string;
}

interface Node {
  id: string;
  type: string;
  name: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
  emoji: string;
  props: Record<string, any>;
}

interface Edge {
  source: string;
  target: string;
  relation: string;
}

export function InteractiveKnowledgeGraph({ wardId, city = "Kolkata" }: InteractiveKnowledgeGraphProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [graphData, setGraphData] = useState<{ nodes: any[]; edges: any[]; summary: any } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hoveredNode, setHoveredNode] = useState<Node | null>(null);
  const [selectedNode, setSelectedNode] = useState<Node | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("All");
  const [zoomDisplay, setZoomDisplay] = useState(1);

  const hoveredNodeRef = useRef<Node | null>(null);
  const selectedNodeRef = useRef<Node | null>(null);
  const searchQueryRef = useRef("");
  const typeFilterRef = useRef("All");
  const zoomRef = useRef(1);
  const pinchDistRef = useRef<number | null>(null);

  useEffect(() => {
    hoveredNodeRef.current = hoveredNode;
  }, [hoveredNode]);
  useEffect(() => {
    selectedNodeRef.current = selectedNode;
  }, [selectedNode]);
  useEffect(() => {
    searchQueryRef.current = searchQuery.trim().toLowerCase();
  }, [searchQuery]);
  useEffect(() => {
    typeFilterRef.current = typeFilter;
  }, [typeFilter]);

  const nodeTypes = useMemo(() => {
    if (!graphData?.nodes) return ["All"];
    const unique = Array.from(new Set(graphData.nodes.map((n: any) => String(n.type))));
    return ["All", ...unique];
  }, [graphData]);

  // Simulation physics refs (to avoid React render cycle delays)
  const nodesRef = useRef<Node[]>([]);
  const edgesRef = useRef<Edge[]>([]);
  const draggedNodeRef = useRef<Node | null>(null);
  const mouseRef = useRef({ x: 0, y: 0 });

  // Load knowledge graph data
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    api
      .getWardKnowledgeGraph(wardId)
      .then((data) => {
        if (!active) return;
        setGraphData(data);

        // Map nodes to visual physics nodes
        const width = containerRef.current?.clientWidth || 600;
        const height = containerRef.current?.clientHeight || 450;

        const mappedNodes: Node[] = data.nodes.map((n: any, idx: number) => {
          // Determine size, color & icon based on node type
          let radius = 16;
          let color = "#3b82f6"; // default blue
          let emoji = "🌐";
          
          if (n.type === "Ward") {
            radius = 24;
            color = "#06b6d4"; // cyan
            emoji = "🏢";
          } else if (n.type === "Industry") {
            radius = 18;
            color = "#f97316"; // orange
            emoji = "🏭";
          } else if (n.type === "Stack") {
            radius = 12;
            color = "#d946ef"; // magenta
            emoji = "💨";
          } else if (n.type === "Violation") {
            radius = 14;
            color = "#ef4444"; // red
            emoji = "⚠️";
          } else if (n.type === "EnforcementAction") {
            radius = 16;
            color = "#eab308"; // yellow
            emoji = "⚖️";
          } else if (n.type === "Outcome") {
            radius = 15;
            color = "#10b981"; // emerald
            emoji = "✅";
          }

          // Initial positions arranged in a circle to avoid overlapping start
          const angle = (idx / data.nodes.length) * Math.PI * 2;
          const dist = 100 + Math.random() * 50;

          return {
            id: n.id,
            type: n.type,
            name: n.name || n.type,
            x: width / 2 + Math.cos(angle) * dist,
            y: height / 2 + Math.sin(angle) * dist,
            vx: 0,
            vy: 0,
            radius,
            color,
            emoji,
            props: n,
          };
        });

        nodesRef.current = mappedNodes;
        edgesRef.current = data.edges;
        setLoading(false);
      })
      .catch((err) => {
        console.error("Failed to load knowledge graph:", err);
        if (active) {
          setError("Failed to fetch graph data from AETHER server.");
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [wardId]);

  // Main Canvas & Simulation Loop
  useEffect(() => {
    if (loading || !canvasRef.current) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animationId: number;

    // Simulation parameters
    const repulsionConstant = 1200;
    const springConstant = 0.05;
    const desiredLength = 70;
    const gravityConstant = 0.04;
    const friction = 0.85;

    // Render loop
    const tick = () => {
      const nodes = nodesRef.current;
      const edges = edgesRef.current;
      const width = canvas.width;
      const height = canvas.height;
      const center = { x: width / 2, y: height / 2 };

      // 1. Physics: Repulsion between all node pairs (Coulomb's Law fallback)
      for (let i = 0; i < nodes.length; i++) {
        const n1 = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const n2 = nodes[j];
          const dx = n2.x - n1.x;
          const dy = n2.y - n1.y;
          const dist = Math.sqrt(dx * dx + dy * dy) || 1.0;
          
          if (dist < 300) {
            // Force strength is inversely proportional to distance
            const force = repulsionConstant / (dist * dist);
            const fx = (dx / dist) * force;
            const fy = (dy / dist) * force;

            // Apply opposite forces
            if (n1 !== draggedNodeRef.current) {
              n1.vx -= fx;
              n1.vy -= fy;
            }
            if (n2 !== draggedNodeRef.current) {
              n2.vx += fx;
              n2.vy += fy;
            }
          }
        }
      }

      // 2. Physics: Springs between connected nodes (Hooke's Law)
      edges.forEach((edge) => {
        const sourceNode = nodes.find((n) => n.id === edge.source);
        const targetNode = nodes.find((n) => n.id === edge.target);
        if (!sourceNode || !targetNode) return;

        const dx = targetNode.x - sourceNode.x;
        const dy = targetNode.y - sourceNode.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1.0;
        
        // Spring force formula: F = k * (x - d)
        const displacement = dist - desiredLength;
        const force = springConstant * displacement;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;

        if (sourceNode !== draggedNodeRef.current) {
          sourceNode.vx += fx;
          sourceNode.vy += fy;
        }
        if (targetNode !== draggedNodeRef.current) {
          targetNode.vx -= fx;
          targetNode.vy -= fy;
        }
      });

      // 3. Physics: Central Gravity & Velocity Integration
      nodes.forEach((n) => {
        if (n === draggedNodeRef.current) return;

        // Pull towards center
        const dx = center.x - n.x;
        const dy = center.y - n.y;
        n.vx += dx * gravityConstant;
        n.vy += dy * gravityConstant;

        // Apply friction and update position
        n.vx *= friction;
        n.vy *= friction;
        n.x += n.vx;
        n.y += n.vy;

        // Keep inside bounds
        n.x = Math.max(n.radius, Math.min(width - n.radius, n.x));
        n.y = Math.max(n.radius, Math.min(height - n.radius, n.y));
      });

      // 4. Update dragged node position directly to mouse
      const draggedNode = draggedNodeRef.current;
      if (draggedNode) {
        draggedNode.x = mouseRef.current.x;
        draggedNode.y = mouseRef.current.y;
        draggedNode.vx = 0;
        draggedNode.vy = 0;
      }

      // 5. Drawing: Clear screen & apply zoom transform centered on canvas
      ctx.clearRect(0, 0, width, height);
      ctx.save();
      const z = zoomRef.current;
      ctx.translate(width / 2, height / 2);
      ctx.scale(z, z);
      ctx.translate(-width / 2, -height / 2);

      // Draw subtle grid pattern background
      ctx.strokeStyle = "rgba(255, 255, 255, 0.02)";
      ctx.lineWidth = 1;
      const gridSize = 25;
      for (let x = 0; x < width; x += gridSize) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
      for (let y = 0; y < height; y += gridSize) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      // 6. Drawing: Links (edges)
      edges.forEach((edge) => {
        const sourceNode = nodes.find((n) => n.id === edge.source);
        const targetNode = nodes.find((n) => n.id === edge.target);
        if (!sourceNode || !targetNode) return;

        // Glow line path
        ctx.beginPath();
        ctx.moveTo(sourceNode.x, sourceNode.y);
        ctx.lineTo(targetNode.x, targetNode.y);
        
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
        ctx.stroke();

        // Draw animated flow particle dots along links
        const timeTick = (Date.now() / 1500) % 1.0;
        const particleX = sourceNode.x + (targetNode.x - sourceNode.x) * timeTick;
        const particleY = sourceNode.y + (targetNode.y - sourceNode.y) * timeTick;

        ctx.beginPath();
        ctx.arc(particleX, particleY, 2.5, 0, Math.PI * 2);
        ctx.fillStyle = sourceNode.color;
        ctx.shadowBlur = 8;
        ctx.shadowColor = sourceNode.color;
        ctx.fill();
        ctx.shadowBlur = 0; // reset
      });

      // 7. Drawing: Nodes
      const q = searchQueryRef.current;
      const tf = typeFilterRef.current;
      nodes.forEach((n) => {
        const isHovered =
          hoveredNodeRef.current?.id === n.id || selectedNodeRef.current?.id === n.id;
        const matchesType = tf === "All" || n.type === tf;
        const matchesSearch = !q || n.name.toLowerCase().includes(q) || n.type.toLowerCase().includes(q);
        ctx.globalAlpha = matchesType && matchesSearch ? 1 : 0.18;

        // Glowing outer aura
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.radius + (isHovered ? 4 : 2), 0, Math.PI * 2);
        ctx.fillStyle = `${n.color}22`; // transparent glow
        ctx.fill();

        // Node center
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2);
        ctx.fillStyle = "#0f172a"; // dark background
        ctx.strokeStyle = n.color;
        ctx.lineWidth = isHovered ? 3 : 2;
        ctx.stroke();
        ctx.fill();

        // Emoji Icon
        ctx.font = `${n.radius * 1.1}px Arial`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(n.emoji, n.x, n.y);

        // Labels
        ctx.font = "bold 9px sans-serif";
        ctx.fillStyle = isHovered ? "#ffffff" : "#94a3b8";
        ctx.textAlign = "center";
        ctx.fillText(n.name.length > 12 ? `${n.name.slice(0, 10)}..` : n.name, n.x, n.y + n.radius + 12);
      });
      ctx.globalAlpha = 1;
      ctx.restore();

      animationId = requestAnimationFrame(tick);
    };

    tick();

    return () => {
      cancelAnimationFrame(animationId);
    };
  }, [loading]);

  // Handle container resizing to fit canvas
  useEffect(() => {
    if (loading) return;
    const handleResize = () => {
      if (!canvasRef.current || !containerRef.current) return;
      canvasRef.current.width = containerRef.current.clientWidth;
      canvasRef.current.height = containerRef.current.clientHeight;
    };
    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [loading]);

  const toWorldCoords = useCallback((clientX: number, clientY: number) => {
    if (!canvasRef.current) return { x: 0, y: 0 };
    const rect = canvasRef.current.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const cx = canvasRef.current.width / 2;
    const cy = canvasRef.current.height / 2;
    const z = zoomRef.current;
    return {
      x: (sx - cx) / z + cx,
      y: (sy - cy) / z + cy,
    };
  }, []);

  const findNodeAt = useCallback((worldX: number, worldY: number, pad = 6) => {
    const nodes = nodesRef.current;
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i];
      const dx = n.x - worldX;
      const dy = n.y - worldY;
      if (Math.sqrt(dx * dx + dy * dy) < n.radius + pad) {
        return n;
      }
    }
    return null;
  }, []);

  const applyZoom = useCallback((nextZoom: number) => {
    const clamped = Math.max(0.5, Math.min(2.5, Number(nextZoom.toFixed(2))));
    zoomRef.current = clamped;
    setZoomDisplay(clamped);
  }, []);

  // Mouse / Touch Handlers for Drag, Pinch-Zoom & Selection
  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      const { x, y } = toWorldCoords(e.clientX, e.clientY);
      mouseRef.current = { x, y };
      setHoveredNode(findNodeAt(x, y, 5));
    },
    [toWorldCoords, findNodeAt]
  );

  const handleMouseDown = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      const { x, y } = toWorldCoords(e.clientX, e.clientY);
      mouseRef.current = { x, y };
      const hit = findNodeAt(x, y, 8);
      if (hit) {
        draggedNodeRef.current = hit;
        setSelectedNode(hit);
      }
    },
    [toWorldCoords, findNodeAt]
  );

  const handleMouseUp = useCallback(() => {
    draggedNodeRef.current = null;
  }, []);

  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      applyZoom(zoomRef.current + (e.deltaY < 0 ? 0.15 : -0.15));
    },
    [applyZoom]
  );

  const handleTouchStart = useCallback(
    (e: React.TouchEvent<HTMLCanvasElement>) => {
      if (e.touches.length === 2) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        pinchDistRef.current = Math.hypot(dx, dy);
        draggedNodeRef.current = null;
        return;
      }
      if (e.touches.length === 1) {
        const { x, y } = toWorldCoords(e.touches[0].clientX, e.touches[0].clientY);
        mouseRef.current = { x, y };
        const hit = findNodeAt(x, y, 12);
        if (hit) {
          draggedNodeRef.current = hit;
          setSelectedNode(hit);
          setHoveredNode(hit);
        }
      }
    },
    [toWorldCoords, findNodeAt]
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent<HTMLCanvasElement>) => {
      if (e.touches.length === 2 && pinchDistRef.current !== null) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        const ratio = dist / Math.max(1, pinchDistRef.current);
        applyZoom(zoomRef.current * ratio);
        pinchDistRef.current = dist;
        return;
      }
      if (e.touches.length === 1 && draggedNodeRef.current) {
        const { x, y } = toWorldCoords(e.touches[0].clientX, e.touches[0].clientY);
        mouseRef.current = { x, y };
      }
    },
    [toWorldCoords, applyZoom]
  );

  const handleTouchEnd = useCallback(() => {
    draggedNodeRef.current = null;
    pinchDistRef.current = null;
  }, []);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center h-[350px] gap-2 text-[var(--text-muted)] text-xs">
        <div className="w-6 h-6 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" />
        <p>Parsing structural relationships...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center h-[350px] text-red-600 dark:text-red-400 text-xs font-semibold">
        ⚠️ {error}
      </div>
    );
  }

  const inspectedNode = selectedNode || hoveredNode;
  const inspectedCity = inspectedNode?.props?.city || city;

  return (
    <div className="flex flex-col md:flex-row h-[440px] bg-[#090d16] border border-[var(--border-subtle)] rounded-xl overflow-hidden relative" ref={containerRef}>
      
      {/* ── Top Floating Search & Filter Toolbar ── */}
      <div className="absolute top-2.5 left-2.5 right-2.5 md:right-[252px] z-20 flex flex-wrap items-center gap-1.5 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900/90 border border-slate-700/80 text-[11px] text-slate-200 backdrop-blur-md">
          <Search className="w-3 h-3 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter nodes..."
            className="bg-transparent w-28 sm:w-36 focus:outline-none text-[11px] placeholder:text-slate-500 text-slate-100"
          />
        </div>
        <div className="pointer-events-auto flex flex-wrap gap-1">
          {nodeTypes.slice(0, 5).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-colors cursor-pointer ${
                typeFilter === t
                  ? "bg-orange-500/20 border-orange-500/50 text-orange-300"
                  : "bg-slate-900/85 border-slate-800 text-slate-400 hover:text-slate-200"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="pointer-events-auto ml-auto flex items-center gap-1 bg-slate-900/90 border border-slate-800 rounded-lg px-1.5 py-0.5 text-[10px] text-slate-300">
          <button type="button" onClick={() => applyZoom(zoomRef.current - 0.2)} aria-label="Zoom out" className="p-0.5 hover:text-white cursor-pointer">
            <ZoomOut className="w-3 h-3" />
          </button>
          <span className="font-mono px-1">{Math.round(zoomDisplay * 100)}%</span>
          <button type="button" onClick={() => applyZoom(zoomRef.current + 0.2)} aria-label="Zoom in" className="p-0.5 hover:text-white cursor-pointer">
            <ZoomIn className="w-3 h-3" />
          </button>
          <button type="button" onClick={() => applyZoom(1)} aria-label="Reset zoom" className="p-0.5 hover:text-white cursor-pointer">
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* ── Canvas Visualizer ── */}
      <canvas
        ref={canvasRef}
        onMouseMove={handleMouseMove}
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={handleWheel}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className="flex-1 cursor-grab active:cursor-grabbing h-full touch-none"
      />

      {/* ── Right HUD Sidebar Overlay ── */}
      <div className="w-full md:w-60 bg-[var(--surface-2)] border-t md:border-t-0 md:border-l border-[var(--border-subtle)] p-4 flex flex-col gap-3.5 z-10 select-none overflow-y-auto text-[var(--text-primary)]">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
          <span className="text-[10px] font-black uppercase tracking-wider text-orange-600 dark:text-orange-400">Knowledge HUD</span>
          <span className="text-[9px] px-1.5 py-0.5 rounded bg-orange-500/10 border border-orange-500/20 text-orange-600 dark:text-orange-400 font-bold">NetworkX</span>
        </div>

        {/* Hover / Selected detail box */}
        {!inspectedNode ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-4 text-[10px] text-[var(--text-muted)] border border-dashed border-[var(--border-subtle)] rounded-xl">
            <span className="text-xl mb-1.5">🖱️</span>
            Hover, tap, or drag any node to inspect properties or fly to the live map.
          </div>
        ) : (
          <div className="flex-1 space-y-3 text-xs animate-fade-in">
            <div className="flex items-center gap-2">
              <span className="text-xl">{inspectedNode.emoji}</span>
              <div>
                <h4 className="font-bold text-[var(--text-primary)] leading-tight">{inspectedNode.name}</h4>
                <span className="text-[9px] text-[var(--text-muted)] font-semibold uppercase">{inspectedNode.type}</span>
              </div>
            </div>

            <div className="bg-[var(--surface-elevated)] p-2.5 rounded-lg border border-[var(--border-subtle)] text-[10px] space-y-1.5 font-mono text-[var(--text-secondary)]">
              {inspectedNode.type === "Ward" && (
                <>
                  <p><span className="text-[var(--text-muted)]">CITY:</span> {inspectedNode.props.city}</p>
                  <p><span className="text-[var(--text-muted)]">NO:</span> {inspectedNode.props.ward_no}</p>
                  <p><span className="text-[var(--text-muted)]">AQI:</span> {inspectedNode.props.aqi_current}</p>
                  <p><span className="text-[var(--text-muted)]">RISK:</span> {inspectedNode.props.risk_score}</p>
                </>
              )}
              {inspectedNode.type === "Industry" && (
                <>
                  <p><span className="text-[var(--text-muted)]">TYPE:</span> {inspectedNode.props.type}</p>
                  <p><span className="text-[var(--text-muted)]">RISK INDEX:</span> {inspectedNode.props.risk_score}</p>
                  <p><span className="text-[var(--text-muted)]">PERMIT:</span> <span className={inspectedNode.props.permit_valid ? "text-emerald-700 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}>{inspectedNode.props.permit_valid ? "VALID" : "EXPIRED"}</span></p>
                  <p><span className="text-[var(--text-muted)]">VIOLATIONS:</span> {inspectedNode.props.violation_count}</p>
                </>
              )}
              {inspectedNode.type === "Stack" && (
                <>
                  <p><span className="text-[var(--text-muted)]">HEIGHT:</span> {inspectedNode.props.height}m</p>
                  <p><span className="text-[var(--text-muted)]">DIAMETER:</span> {inspectedNode.props.diameter}m</p>
                  <p><span className="text-[var(--text-muted)]">PM2.5:</span> {inspectedNode.props.pm25_mg_nm3} mg/Nm³</p>
                  <p><span className="text-[var(--text-muted)]">CEMS STATUS:</span> <span className={inspectedNode.props.cems_active ? "text-emerald-700 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}>{inspectedNode.props.cems_active ? "ONLINE" : "OFFLINE"}</span></p>
                </>
              )}
              {inspectedNode.type === "Violation" && (
                <>
                  <p><span className="text-[var(--text-muted)]">POLLUTANT:</span> {inspectedNode.props.pollutant || "N/A"}</p>
                  <p><span className="text-[var(--text-muted)]">MEASURED:</span> {inspectedNode.props.measured_value || 0} ug/m³</p>
                  <p><span className="text-[var(--text-muted)]">LIMIT:</span> {inspectedNode.props.regulatory_limit || 0} ug/m³</p>
                  {inspectedNode.props.measured_value !== undefined && inspectedNode.props.regulatory_limit !== undefined && (
                    <p className="text-orange-600 dark:text-orange-400 mt-1 whitespace-pre-wrap leading-normal font-sans">
                      Warning threshold violated by {(inspectedNode.props.measured_value - inspectedNode.props.regulatory_limit).toFixed(1)} units.
                    </p>
                  )}
                </>
              )}
              {inspectedNode.type === "EnforcementAction" && (
                <>
                  <p><span className="text-[var(--text-muted)]">ACTION:</span> {inspectedNode.props.action_type}</p>
                  <p><span className="text-[var(--text-muted)]">SEVERITY:</span> {inspectedNode.props.severity}</p>
                  <p><span className="text-[var(--text-muted)]">AUTHORITY:</span> {inspectedNode.props.enforcing_authority}</p>
                </>
              )}
              {inspectedNode.type === "Outcome" && (
                <>
                  <p><span className="text-[var(--text-muted)]">EFFECT:</span> {inspectedNode.props.aqi_drop_effect}</p>
                  <p><span className="text-[var(--text-muted)]">P-VALUE:</span> {inspectedNode.props.causal_p_value}</p>
                  <p><span className="text-[var(--text-muted)]">SAVINGS:</span> ₹ {inspectedNode.props.health_savings_lakhs} Lakhs</p>
                </>
              )}
            </div>

            <Link
              href={`/dashboard?city=${encodeURIComponent(inspectedCity)}&ward_id=${wardId}`}
              className="w-full py-1.5 px-2.5 rounded-lg bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/35 text-orange-700 dark:text-orange-300 text-[10px] font-bold flex items-center justify-center gap-1.5 transition-colors"
            >
              <MapPin className="w-3 h-3" />
              <span>Inspect on Live Map →</span>
            </Link>
          </div>
        )}

        {/* Stats footer summary */}
        {graphData?.summary && (
          <div className="border-t border-[var(--border-subtle)] pt-3 text-[10px] text-[var(--text-muted)] space-y-1">
            <div className="flex justify-between">
              <span>Total Wards:</span>
              <span className="font-bold text-[var(--text-primary)]">
                {graphData.summary.total_wards ?? (graphData.nodes?.filter((n: any) => n.type === "Ward").length || 1)}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Monitored Industries:</span>
              <span className="font-bold text-[var(--text-primary)]">{graphData.summary.total_industries}</span>
            </div>
            <div className="flex justify-between">
              <span>Known Violations:</span>
              <span className="font-bold text-red-600 dark:text-red-400">{graphData.summary.total_violations}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
