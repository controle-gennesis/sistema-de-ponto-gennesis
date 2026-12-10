/** Reticências animadas. Os três pontos ocupam sempre o mesmo espaço, então o texto não treme. */
export function Pontinhos() {
  return (
    <span aria-hidden>
      <span>.</span>
      <span className="ligacao-ponto-2">.</span>
      <span className="ligacao-ponto-3">.</span>
    </span>
  );
}
