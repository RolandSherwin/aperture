import { ShieldCheck } from 'lucide-react';
import { PROTO_COPY } from './copy.ts';
import { REPLY, type KnobOption } from './reply.ts';
import './evidence.css';

interface ProofReceiptProps {
  option: KnobOption;
}

export function ProofReceipt({ option }: ProofReceiptProps) {
  const proof = REPLY.proof[option];
  return (
    <section className="receipt" key={option} aria-label={PROTO_COPY.proofTitle}>
      <header className="receipt-head">
        <ShieldCheck size={14} />
        <span className="receipt-title">{proof.title}</span>
        <span className="receipt-result">{proof.result}</span>
      </header>
      <dl className="receipt-rows">
        {proof.rows.map((row) => (
          <div key={row.label} className="receipt-row">
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
      <p className="receipt-seed">{proof.seed}</p>
    </section>
  );
}
