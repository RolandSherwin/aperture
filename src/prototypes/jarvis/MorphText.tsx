interface MorphTextProps {
  text: string;
  className?: string;
}

export function MorphText({ text, className }: MorphTextProps) {
  return (
    <span key={text} className={className ? `morph ${className}` : 'morph'}>
      {text}
    </span>
  );
}
