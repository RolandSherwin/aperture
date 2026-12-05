import type { KnobOption } from './reply.ts';

export type NodeTone = 'base' | 'amber' | 'emerald';

export interface DiagramNode {
  id: string;
  label: string;
  sub: string;
  x: number;
  y: number;
  tone: NodeTone;
}

export interface DiagramEdge {
  from: string;
  to: string;
  label?: string;
}

export interface Diagram {
  nodes: readonly DiagramNode[];
  edges: readonly DiagramEdge[];
}

export const DIAGRAM_VIEW = { width: 640, height: 210, nodeW: 132, nodeH: 46 } as const;

const USERS: DiagramNode = { id: 'users', label: 'Clients', sub: 'HTTPS', x: 2, y: 82, tone: 'base' };
const ALB: DiagramNode = { id: 'alb', label: 'ALB', sub: '2 zones · drain 30s', x: 170, y: 82, tone: 'base' };
const RDS: DiagramNode = { id: 'rds', label: 'Postgres', sub: 'RDS Multi-AZ', x: 506, y: 82, tone: 'base' };

export const DIAGRAMS: Record<KnobOption, Diagram> = {
  rolling: {
    nodes: [
      USERS,
      ALB,
      { id: 'a', label: 'api-a · v42', sub: 'eu-west-1a · ready', x: 338, y: 24, tone: 'emerald' },
      { id: 'b', label: 'api-b · v41', sub: 'eu-west-1b · draining', x: 338, y: 140, tone: 'amber' },
      RDS,
    ],
    edges: [
      { from: 'users', to: 'alb' },
      { from: 'alb', to: 'a', label: 'new' },
      { from: 'alb', to: 'b', label: 'drain' },
      { from: 'a', to: 'rds' },
      { from: 'b', to: 'rds' },
    ],
  },
  blueGreen: {
    nodes: [
      USERS,
      ALB,
      { id: 'green', label: 'green · v42', sub: 'target group · 2 boxes', x: 338, y: 24, tone: 'emerald' },
      { id: 'blue', label: 'blue · v41', sub: 'target group · standby', x: 338, y: 140, tone: 'amber' },
      RDS,
    ],
    edges: [
      { from: 'users', to: 'alb' },
      { from: 'alb', to: 'green', label: '100' },
      { from: 'alb', to: 'blue', label: '0' },
      { from: 'green', to: 'rds' },
      { from: 'blue', to: 'rds' },
    ],
  },
};
