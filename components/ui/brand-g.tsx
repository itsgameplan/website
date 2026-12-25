/** The G of the Gameplan logo in gold, in a white circle with a thin gold ring, for the wall between pages (styles: .gp-g in app/nav.css). */
export function BrandG() {
  return (
    <span className="gp-g">
      <svg viewBox="-44 -44 600 600" aria-hidden="true">
        <defs>
          <linearGradient id="gp-gold" x1="100" y1="98" x2="412" y2="414" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#e3b36b" /><stop offset=".45" stopColor="#d39b57" /><stop offset=".7" stopColor="#dcab66" /><stop offset="1" stopColor="#b97b42" />
          </linearGradient>
        </defs>
        <circle cx="256" cy="256" r="296" fill="#fff" stroke="#d8a45d" strokeWidth="4" />
        <path fill="url(#gp-gold)" d="M276.11 97.98C264 97 250 97 238.64 98.18C209.12 101.41 183.11 111.37 161.21 127.83C127.63 153.07 106.67 190.72 101.24 235.56C100.2 248 100.2 262 101.02 274.58C103.25 296.22 110.48 319.56 120.51 337.44C144.72 380.64 185.77 407.59 236.81 413.81C250 415.2 264 415.2 277.78 413.8C302.01 410.86 326.34 401.94 345.46 388.99C361.06 378.42 377.16 361.48 387.5 344.77C401.15 322.7 409.4 295.88 411.05 268.22L411.67 238.33L255.09 238.02V290.42H334.12L333.88 292.1C332.43 301.98 330.94 306.92 327.23 314.19C317.62 332.96 298.43 345.53 273.78 349.19C265.86 350.37 249.34 350.36 242.6 349.17C202.34 342.08 173.8 306.24 171.82 260.27C170.7 234.16 178.8 209.32 194.64 190.29C206.42 176.15 223.01 166.49 242.06 162.68C249.43 161.2 266.48 161.21 274.49 162.7C294.78 166.45 311.3 176.55 323.17 192.43L327.39 197.81L391.72 167.38C392.25 166.92 385.08 156.15 380.35 150.31C355.68 119.84 319.74 101.79 276.11 97.98Z" />
      </svg>
    </span>
  );
}
