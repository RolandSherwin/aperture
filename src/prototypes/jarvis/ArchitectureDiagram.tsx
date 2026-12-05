import { PROTO_COPY } from './copy.ts';
import { DIAGRAM_VIEW, DIAGRAMS, type DiagramNode } from './diagram.ts';
import type { KnobOption } from './reply.ts';
import './evidence.css';

interface ArchitectureDiagramProps {
  option: KnobOption;
}

const { width, height, nodeW, nodeH } = DIAGRAM_VIEW;
const LABEL_LIFT = 6;

function anchors(from: DiagramNode, to: DiagramNode) {
  return { x1: from.x + nodeW, y1: from.y + nodeH / 2, x2: to.x, y2: to.y + nodeH / 2 };
}

export function ArchitectureDiagram({ option }: ArchitectureDiagramProps) {
  const diagram = DIAGRAMS[option];
  const byId = new Map(diagram.nodes.map((node) => [node.id, node]));
  return (
    <figure className="diagram" key={option}>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={PROTO_COPY.diagramTitle}>
        {diagram.edges.map((edge) => {
          const from = byId.get(edge.from);
          const to = byId.get(edge.to);
          if (!from || !to) return null;
          const { x1, y1, x2, y2 } = anchors(from, to);
          const bend = (x1 + x2) / 2;
          return (
            <g key={`${edge.from}-${edge.to}`} className="diagram-edge" data-tone={to.tone}>
              <path d={`M${x1},${y1} C${bend},${y1} ${bend},${y2} ${x2},${y2}`} />
              {edge.label && (
                <text x={bend} y={(y1 + y2) / 2 - LABEL_LIFT} textAnchor="middle">
                  {edge.label}
                </text>
              )}
            </g>
          );
        })}
        {diagram.nodes.map((node) => (
          <g key={node.id} className="diagram-node" data-tone={node.tone} transform={`translate(${node.x} ${node.y})`}>
            <rect width={nodeW} height={nodeH} rx={9} />
            <text x={12} y={20} className="diagram-label">
              {node.label}
            </text>
            <text x={12} y={35} className="diagram-sub">
              {node.sub}
            </text>
          </g>
        ))}
      </svg>
    </figure>
  );
}
