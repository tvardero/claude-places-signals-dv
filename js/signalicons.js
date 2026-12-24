'use strict';
/** Signal icons after the Polish signals, drawn with canvas paths so they stay sharp at any size.
 * Every icon is drawn in a 32x32 box centered on (x, y), `size` is the box's edge in pixels.
 * Lamp letters: g green, y yellow, r red, w white, b blue. */

/** Signal types and their display names */
export const signalTypes = {
    entry: 'Entry signal',
    exit: 'Exit signal',
    repeater: 'Repeater signal',
    distant: 'Distant signal',
    bigShunting: 'Big shunting signal',
    smallShunting: 'Small shunting signal',
    terminus: 'Terminus signal',
    s1: 'Stop signal (S1)',
    shuntingLimit: 'Shunting limit (W5)',
    dwarfExit: 'Dwarf exit signal',
    abs: 'Automatic block signal',
    absS1a: 'Automatic block signal (with S1a)',
    wrongSide: 'Wrong side signal (W15)',
    w11a: 'Signal forewarning (W11a)',
    z1: 'Buffer stop (Z1)',
    d1: 'Track closed (D1)',
};

/** The variants of entry and exit signals, by the speed bars they have under the head (green first, then yellow) */
const barVariants = ['green and yellow bars', 'green bar', 'yellow bar', 'no bars'];

/** The state of the last automatic block signal before a post or a station, it has the W18 board under it. The others have no state. */
const lastState = 'Last (W18)';
const absStates = [undefined, lastState];

/** States an icon can show, for the types that have more than one: repeaters show their number, entry and exit signals their speed bars, wrong side signals the side of the track they stand on
 * (a signal without a state has both bars) */
export const signalStates = {
    repeater: ['I', 'II', 'III'],
    entry: barVariants,
    exit: barVariants,
    w11a: ['3 stripes', '2 stripes', '1 stripe'],
    wrongSide: ['Signal placed on the left', 'Signal placed on the right'],
    abs: absStates,
    absS1a: absStates,
};

/** Top edge of the head of every signal that stands on a pole, so they line up */
const headTop = -10;
/** Bottom end of the pole of those signals: two stripes (poleStripe) show under both speed bars of the longest head (five lamps, bottom at 12,
 * and 6.2 of backboard) */
const poleEnd = 21.4;

/** Width of the board of a sign, the same as a signal head with one column of lamps. Only D1 is wider. */
const signWidth = 7.2;
const d1Width = 12;
/** Top edge of a sign and bottom end of its pole: a sign is half as tall as a signal on a pole */
const signTop = -5;
const signEnd = signTop + (poleEnd - headTop)/2;

const colors = {
    r: '#e22',
    y: '#fc0',
    g: '#2c4',
    w: '#fff',
    b: '#28f',
    off: '#3a3a3a',
    body: '#111',
    outline: '#fff',
};

/** Lengths in icon units of the stripes of a pole and of an outline */
const poleStripe = 1.6;
const outlineStripe = 2.4;

/** Strokes the current path in white stripes and stripes of the given color
 * @param {string} color The color between the white stripes
 * @param {number} length Length of one stripe */
function strokeStriped(ctx, color, length){
    ctx.save();
    ctx.lineCap = 'butt';
    ctx.strokeStyle = colors.outline;
    ctx.stroke();
    ctx.setLineDash([length, length]);
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.restore();
}

/** Black plate with a white outline and the given lamps from top to bottom, centered on x = 0.
 * @param {string} lamps Lamp letters, row by row from the top (`columns` letters per row)
 * @param {number} top Top edge of the plate
 * @param {string} [lit] If given, only the lamp with this letter is lit, the rest are dark
 * @param {number} [columns] Lamps per row
 * @param {string} [stripes] If given, the outline is striped in this color and white
 * @returns {number} Bottom edge of the plate
 */
function head(ctx, lamps, top, lit, columns = 1, stripes){
    const spacing = 4, radius = 1.7;
    const rows = Math.ceil(lamps.length / columns);
    const height = rows * spacing + 2;
    const halfWidth = columns * spacing / 2 + 1.6;
    ctx.beginPath();
    ctx.roundRect(-halfWidth, top, halfWidth*2, height, 2);
    ctx.fillStyle = colors.body;
    ctx.fill();
    if(stripes){
        ctx.lineWidth = 1.6;
        strokeStriped(ctx, stripes, outlineStripe);
    }else{
        ctx.lineWidth = 1;
        ctx.strokeStyle = colors.outline;
        ctx.stroke();
    }
    [...lamps].forEach((lamp, i) => {
        ctx.beginPath();
        const column = i % columns, row = Math.floor(i / columns);
        ctx.arc(spacing*(column + 0.5 - columns/2), top + 1 + spacing*(row + 0.5), radius, 0, Math.PI*2);
        ctx.fillStyle = (lit && lamp != lit) ? colors.off : colors[lamp];
        ctx.fill();
    });
    return top + height;
}

/** The pole of a signal or a sign
 * @param {string} [stripes] If given, the pole is thicker and striped in this color and white */
function mast(ctx, from, to, stripes){
    ctx.beginPath();
    ctx.moveTo(0, to); // from the bottom up, so the stripes always show the same way at the bottom
    ctx.lineTo(0, from);
    if(stripes){
        ctx.lineWidth = 2.2;
        strokeStriped(ctx, stripes, poleStripe);
    }else{
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = colors.outline;
        ctx.stroke();
    }
}

function label(ctx, text, y, size = 6){
    ctx.font = `bold ${size}px "Noto Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = colors.body;
    ctx.strokeText(text, 0, y);
    ctx.fillStyle = colors.w;
    ctx.fillText(text, 0, y);
}

/** A signal that stands on the other side of the track than usual: a black triangle on a white plate, a small sign on a short pole.
 * @param {number} direction -1 for a signal placed on the left (the triangle points left), 1 for one placed on the right */
function wrongSide(ctx, direction){
    ctx.beginPath();
    ctx.roundRect(-signWidth/2, signTop, signWidth, signWidth, 1);
    ctx.fillStyle = colors.w;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = colors.body;
    ctx.stroke();
    mast(ctx, signTop + signWidth, signEnd);
    ctx.beginPath();
    const middle = signTop + signWidth/2;
    ctx.moveTo(2.1*direction, middle);
    ctx.lineTo(-1.8*direction, middle - 2.2);
    ctx.lineTo(-1.8*direction, middle + 2.2);
    ctx.closePath();
    ctx.fillStyle = colors.body;
    ctx.fill();
}

/** W18, under the last automatic block signal before a post or a station: a small white board with a hollow circle around a large dot
 * @param {number} top Top edge of the board */
function w18(ctx, top){
    ctx.beginPath();
    ctx.roundRect(-signWidth/2, top, signWidth, signWidth, 0.8);
    ctx.fillStyle = colors.w;
    ctx.fill();
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = colors.body;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, top + signWidth/2, 2.4, 0, Math.PI*2);
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, top + signWidth/2, 1.1, 0, Math.PI*2);
    ctx.fillStyle = colors.body;
    ctx.fill();
}

/** The speed bars (green first, then yellow) of entry and exit signals, they tell the speed the next block allows. They are on one black backboard.
 * @param {number} top Bottom edge of the head, the bars hang under it
 * @param {string} [variant] One of `barVariants`, both bars when not given */
function speedBars(ctx, top, variant = barVariants[0]){
    const bars = [['green', colors.g], ['yellow', colors.y]].filter(([bar]) => variant == barVariants[0] || variant.startsWith(bar));
    if(!bars.length) return;
    const y = top + 1.2; // top of the first bar
    ctx.beginPath();
    ctx.roundRect(-4, top, 8, bars.length*2.2 + 1.8, 1);
    ctx.fillStyle = colors.body;
    ctx.fill();
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = colors.outline;
    ctx.stroke();
    bars.forEach(([, color], i) => {
        ctx.fillStyle = color;
        ctx.fillRect(-2.5, y + i*2.2, 5, 1.6);
    });
}

const painters = {
    // Five lamps on a pole, the speed bars (green, yellow) under the head tell the speed the next block allows
    entry(ctx, state){
        label(ctx, 'ENTRY', -13);
        const bottom = head(ctx, 'gyryw', headTop);
        mast(ctx, bottom, poleEnd, colors.r);
        speedBars(ctx, bottom, state);
    },
    // The same as the entry signal
    exit(ctx, state){
        label(ctx, 'EXIT', -13);
        const bottom = head(ctx, 'gyryw', headTop);
        mast(ctx, bottom, poleEnd, colors.r);
        speedBars(ctx, bottom, state);
    },
    // Repeats the signal ahead, the number tells which repeater of the (up to three) it is
    repeater(ctx, state){
        label(ctx, 'REPEAT', -13);
        const bottom = head(ctx, 'ygw', headTop);
        mast(ctx, bottom, poleEnd);
        label(ctx, state ?? 'I', 10, 8);
    },
    distant(ctx){
        label(ctx, 'DIST', -13);
        const bottom = head(ctx, 'gy', headTop);
        mast(ctx, bottom, poleEnd);
    },
    // On a pole
    bigShunting(ctx){
        const bottom = head(ctx, 'bw', headTop);
        mast(ctx, bottom, poleEnd, colors.b);
    },
    // The same, low, without a pole
    smallShunting(ctx){
        head(ctx, 'bw', -5);
    },
    // Terminus signal: like the small shunting signal, with a red lamp over the white one
    terminus(ctx){
        head(ctx, 'rw', -5, undefined, 1, colors.r);
    },
    // S1: a single red lamp, on a pole
    s1(ctx){
        const bottom = head(ctx, 'r', headTop);
        mast(ctx, bottom, poleEnd, colors.r);
    },
    // Two lamps wide, three high (green yellow / red white / yellow yellow), low, without a pole, with the EXIT label over it
    dwarfExit(ctx){
        label(ctx, 'EXIT', -10);
        head(ctx, 'gyrwyy', -7, undefined, 2, colors.r);
    },
    // With the state 'Last (W18)' the W18 board is under it
    abs(ctx, state){
        label(ctx, 'ABS', -13);
        const bottom = head(ctx, 'gry', headTop);
        mast(ctx, bottom, poleEnd);
        if(state == lastState) w18(ctx, 5);
    },
    // The same with a fourth lamp, a red one at the bottom (S1a)
    absS1a(ctx, state){
        label(ctx, 'ABS', -13);
        const bottom = head(ctx, 'gryr', headTop);
        mast(ctx, bottom, poleEnd);
        if(state == lastState) w18(ctx, 7);
    },
    // W5, the end of the shunting limit: a white half circle on a short pole, the round side looks away from the station
    shuntingLimit(ctx){
        ctx.beginPath();
        ctx.arc(0, signTop + signWidth/2, signWidth/2, Math.PI, 0);
        ctx.closePath();
        ctx.fillStyle = colors.w;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = colors.body;
        ctx.stroke();
        mast(ctx, signTop + signWidth/2, signEnd);
    },
    // A tall white board on a short pole with diagonal black stripes, the number of them (3 to 1) is in the state (3 when it has none)
    w11a(ctx, state){
        const stripes = Number.parseInt(state) || 3;
        ctx.beginPath();
        ctx.roundRect(-signWidth/2, signTop, signWidth, 13, 1);
        ctx.fillStyle = colors.w;
        ctx.fill();
        ctx.lineWidth = 0.8;
        ctx.strokeStyle = colors.body;
        ctx.stroke();
        ctx.save();
        ctx.clip(); // the board is still the current path
        ctx.lineCap = 'butt';
        ctx.lineWidth = 1.6;
        for(let i=0; i<stripes; i++){
            const middle = signTop + 6.5 + (i - (stripes-1)/2)*3.8;
            ctx.beginPath();
            ctx.moveTo(-4, middle + 3.5);
            ctx.lineTo(4, middle - 3.5);
            ctx.stroke();
        }
        ctx.restore();
        mast(ctx, signTop + 13, signEnd);
    },
    // Z1: a small black square board with a white circle in it and a fat black minus inside the circle, on a short pole
    z1(ctx){
        ctx.beginPath();
        ctx.roundRect(-signWidth/2, signTop, signWidth, signWidth, 0.8);
        ctx.fillStyle = colors.body;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = colors.outline;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, -1.4, 2.6, 0, Math.PI*2);
        ctx.fillStyle = colors.w;
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(-1.8, -1.4);
        ctx.lineTo(1.8, -1.4);
        ctx.lineWidth = 1.3;
        ctx.lineCap = 'butt';
        ctx.strokeStyle = colors.body;
        ctx.stroke();
        mast(ctx, signTop + signWidth, signEnd);
    },
    // D1: a red horizontal bar with a thin white outline, on a short pole
    d1(ctx){
        ctx.beginPath();
        ctx.roundRect(-d1Width/2, signTop, d1Width, 6, 0.8);
        ctx.fillStyle = colors.r;
        ctx.fill();
        ctx.lineWidth = 0.8;
        ctx.strokeStyle = colors.outline;
        ctx.stroke();
        mast(ctx, signTop + 6, signEnd);
    },
    // W15, the triangle points to the side the signal is placed on, which is the state (the right one when it has none)
    wrongSide(ctx, state){
        wrongSide(ctx, state == 'Signal placed on the left' ? -1 : 1);
    },
};

/** Draw a signal icon.
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} type One of the keys of `signalTypes`
 * @param {number} x Center, in pixels
 * @param {number} y Center, in pixels
 * @param {number} size Edge of the 32x32 box, in pixels
 * @param {string} [state] For types in `signalStates`
 */
export function drawSignalIcon(ctx, type, x, y, size, state, rotation = 0){
    const painter = painters[type];
    if(!painter) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rotation);
    ctx.scale(size/32, size/32);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    painter(ctx, state);
    ctx.restore();
}
