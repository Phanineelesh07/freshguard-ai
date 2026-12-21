export default function RiskBadge({ category, score }) {
  const cls = (category || 'Low').toLowerCase();
  return (
    <span className={`badge badge-${cls}`}>
      {score !== undefined && score !== null ? `${score}` : ''}
      {score !== undefined && score !== null ? ' · ' : ''}
      {category || 'Low'}
    </span>
  );
}
