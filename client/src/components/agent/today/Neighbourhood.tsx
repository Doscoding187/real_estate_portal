// Decorative illustration only. The skyline never represents a listing or a market statistic.
export function Neighbourhood() {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute bottom-0 right-[19%] hidden h-full w-[42%] min-[1180px]:block"
      viewBox="0 0 480 108"
      fill="none"
      preserveAspectRatio="xMidYMax meet"
    >
      <circle cx="306" cy="50" r="29" fill="#ffda91" />
      <path
        fill="#d9eafb"
        d="M0 98 77 81l27-17 40-3 27-22 60 7 37 30 49-10 25-21 46-9 92 63v9H0Z"
      />
      <path fill="#bedaf3" d="m33 108 76-33 27 4 49-14 51 18 56-5 56-20 34 6 98 44Z" />
      <g stroke="#6297c2" strokeWidth="1.4" strokeLinejoin="round">
        <path
          d="M62 108V81l25-19 25 19v27m-50-27h50m-42 27V89h14v19m6-11h12v-8H90z"
          fill="#f3faff"
        />
        <path d="m87 62 40 1 21 18v27h-36V81Z" fill="#accde9" />
        <path d="M131 108V53h47v55M127 53h56v-5h-56z" fill="#f5faff" />
        <path
          d="M139 60h11v14h-11zM158 60h11v14h-11zM139 81h11v14h-11zM158 81h11v14h-11z"
          fill="#aaceef"
        />
        <path d="M186 108V28h46v80M182 28h55v-5h-55zM191 23v-6h28v6" fill="#fff" />
        <path d="m232 28 27 9v71h-27z" fill="#94bfe4" />
        {[34, 47, 60, 73, 86].map(y => (
          <path
            key={y}
            transform={'translate(0 ' + y + ')'}
            d="M193 0h7v7h-7zM206 0h7v7h-7zM219 0h7v7h-7z"
            fill="#bee1fa"
          />
        ))}
        <path d="M240 108V76l44-24 42 24v32z" fill="#f8fcff" />
        <path d="m235 78 49-27 46 27m-80-1h67m-66 31V84h23v24m11-10h28V84h-28zm14-14v14" />
        <path d="M325 108V51h42v57m-45-57h49v-5h-49z" fill="#e5f3fd" />
        <path d="M335 60h22v8h-22zm0 15h22v8h-22zm0 15h22v8h-22z" fill="#93bce1" />
        <path d="M374 108V77l19-16 19 16v31zm19-47h31l17 16v31h-29V77z" fill="#e9f5ff" />
        <path d="M382 95V83h20v12zm0-6h20m-10-6v12" />
      </g>
      {[
        [45, 81],
        [118, 76],
        [174, 85],
        [350, 87],
        [421, 82],
        [452, 90],
      ].map(([x, y]) => (
        <g key={x}>
          <ellipse cx={x} cy={y} rx="11" ry="18" fill="#88c3bf" />
          <path
            d={'M' + x + ' 108V' + (y - 6) + 'm0 15 -6 -6m6 0 5 -5'}
            stroke="#418787"
            strokeWidth="1.6"
          />
        </g>
      ))}
      <path
        d="M85 33q6-5 11 0 4-6 10-4m160-7q5-5 10 0 4-6 10-4"
        stroke="#5594c7"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}
