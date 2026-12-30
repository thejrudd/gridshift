import { playMixRows } from '../../../utils/playTypes/playProfile.js';

const percent = (value) => (value == null ? '–' : `${Math.round(value * 100)}%`);

/**
 * What an offense calls, for two sides at once: a team and the NFL, or the two
 * teams in one game. `sides` is `[{ label, mix }, { label, mix }]`.
 */
export default function PlayMix({ sides }) {
  const { types, looks } = playMixRows(sides);
  return (
    <div className="play-mix">
      <div className="play-mix__bars">
        {sides.map(({ label, mix }, side) => (
          <div key={label}>
            <div className="play-mix__head">
              <strong>{label}</strong>
              <span>{percent(mix.pass / mix.n)} pass · {percent(1 - mix.pass / mix.n)} run</span>
            </div>
            <div className="play-mix__bar" aria-hidden="true">
              {types.filter((type) => type.values[side].n).map((type) => (
                <div key={type.id} style={{ flexGrow: type.values[side].share, background: type.color }}>
                  {type.values[side].share >= 0.08 ? percent(type.values[side].share) : ''}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="play-mix__scroll">
        <table>
          <thead>
            <tr>
              <th scope="col" rowSpan="2">Play type</th>
              <th scope="colgroup" colSpan="2">Share of plays</th>
              <th scope="colgroup" colSpan="2">Successful</th>
            </tr>
            <tr>
              {['share', 'success'].flatMap((column) => sides.map(({ label }) => <th key={`${column}:${label}`} scope="col">{label}</th>))}
            </tr>
          </thead>
          {[types, looks].map((rows, group) => (
            <tbody key={group}>
              {rows.map((row) => (
                <tr key={row.id}>
                  <th scope="row">{row.color && <i style={{ background: row.color }} />}{row.label}</th>
                  {row.values.map((value, side) => <td key={`share:${side}`}>{percent(value.share)}</td>)}
                  {row.values.map((value, side) => <td key={`success:${side}`}>{percent(value.success)}</td>)}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      <p className="play-mix__note">A successful play gains 45% of the needed yards on first down, 60% on second down, and all of them on third or fourth.</p>
    </div>
  );
}
