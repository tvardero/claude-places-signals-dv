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
    shuntingLimit: 'Shunting limit (W5)',
    dwarfExit: 'Dwarf exit signal',
    abs: 'Automatic block signal',
    absS1a: 'Automatic block signal (with S1a)',
    departureRepeater: 'Departure repeater signal',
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

/** Black plate with a white outline and the given lamps from top to bottom, centered on x = 0.
 * @param {string} lamps Lamp letters, row by row from the top (`columns` letters per row)
 * @param {number} top Top edge of the plate
 * @param {string} [lit] If given, only the lamp with this letter is lit, the rest are dark
 * @param {number} [columns] Lamps per row
 * @returns {number} Bottom edge of the plate
 */
function head(ctx, lamps, top, lit, columns = 1){
    const spacing = 4, radius = 1.7;
    const rows = Math.ceil(lamps.length / columns);
    const height = rows * spacing + 2;
    const halfWidth = columns * spacing / 2 + 1.6;
    ctx.beginPath();
    ctx.roundRect(-halfWidth, top, halfWidth*2, height, 2);
    ctx.fillStyle = colors.body;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = colors.outline;
    ctx.stroke();
    [...lamps].forEach((lamp, i) => {
        ctx.beginPath();
        const column = i % columns, row = Math.floor(i / columns);
        ctx.arc(spacing*(column + 0.5 - columns/2), top + 1 + spacing*(row + 0.5), radius, 0, Math.PI*2);
        ctx.fillStyle = (lit && lamp != lit) ? colors.off : colors[lamp];
        ctx.fill();
    });
    return top + height;
}

function mast(ctx, from, to){
    ctx.beginPath();
    ctx.moveTo(0, from);
    ctx.lineTo(0, to);
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = colors.outline;
    ctx.stroke();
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
    ctx.roundRect(-5.5, -5, 11, 11, 1.5);
    ctx.fillStyle = colors.w;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = colors.body;
    ctx.stroke();
    mast(ctx, 6, 9);
    ctx.beginPath();
    ctx.moveTo(3.2*direction, 0.5);
    ctx.lineTo(-2.8*direction, -2.8);
    ctx.lineTo(-2.8*direction, 3.8);
    ctx.closePath();
    ctx.fillStyle = colors.body;
    ctx.fill();
}

/** W18, under the last automatic block signal before a post or a station: a small white board with a hollow circle around a large dot
 * @param {number} top Top edge of the board */
function w18(ctx, top){
    ctx.beginPath();
    ctx.roundRect(-4.5, top, 9, 9, 1);
    ctx.fillStyle = colors.w;
    ctx.fill();
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = colors.body;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, top + 4.5, 3, 0, Math.PI*2);
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, top + 4.5, 1.4, 0, Math.PI*2);
    ctx.fillStyle = colors.body;
    ctx.fill();
}

/** The speed bars (green first, then yellow) of entry and exit signals, they tell the speed the next block allows
 * @param {number} top Bottom edge of the head, the bars hang under it
 * @param {string} [variant] One of `barVariants`, both bars when not given */
function speedBars(ctx, top, variant = barVariants[0]){
    let y = top + 1.5;
    for(const [bar, color] of [['green', colors.g], ['yellow', colors.y]]){
        if(variant != barVariants[0] && !variant.startsWith(bar)) continue;
        ctx.fillStyle = color;
        ctx.fillRect(-2.5, y, 5, 2);
        y += 2.5;
    }
}

const painters = {
    // Five lamps on a pole, the speed bars (green, yellow) under the head tell the speed the next block allows
    entry(ctx, state){
        label(ctx, 'ENTRY', -13);
        const bottom = head(ctx, 'gyryw', -10);
        mast(ctx, bottom, 16);
        speedBars(ctx, bottom, state);
    },
    // The same as the entry signal
    exit(ctx, state){
        label(ctx, 'EXIT', -13);
        const bottom = head(ctx, 'gyryw', -10);
        mast(ctx, bottom, 16);
        speedBars(ctx, bottom, state);
    },
    // Repeats the signal ahead, the number tells which repeater of the (up to three) it is
    repeater(ctx, state){
        label(ctx, 'REPEAT', -13);
        const bottom = head(ctx, 'ygw', -10);
        mast(ctx, bottom, 16);
        label(ctx, state ?? 'I', 10, 8);
    },
    distant(ctx){
        label(ctx, 'DIST', -13);
        const bottom = head(ctx, 'gy', -10);
        mast(ctx, bottom, 16);
    },
    // On a pole
    bigShunting(ctx){
        const bottom = head(ctx, 'bw', -10);
        mast(ctx, bottom, 16);
    },
    // The same, low, without a pole
    smallShunting(ctx){
        head(ctx, 'bw', -5);
    },
    // Two lamps wide, three high (green yellow / red white / yellow yellow), low, without a pole, with the EXIT label over it
    dwarfExit(ctx){
        label(ctx, 'EXIT', -10);
        head(ctx, 'gyrwyy', -7, undefined, 2);
    },
    // With the state 'Last (W18)' the W18 board is under it
    abs(ctx, state){
        label(ctx, 'ABS', -13);
        const bottom = head(ctx, 'gry', -10);
        mast(ctx, bottom, 16);
        if(state == lastState) w18(ctx, 5);
    },
    // The same with a fourth lamp, a red one at the bottom (S1a)
    absS1a(ctx, state){
        label(ctx, 'ABS', -13);
        const bottom = head(ctx, 'gryr', -10);
        mast(ctx, bottom, 16);
        if(state == lastState) w18(ctx, 7);
    },
    // A hollow green circle on a backboard, on a pole
    departureRepeater(ctx){
        ctx.beginPath();
        ctx.roundRect(-4.5, -10, 9, 9, 1.5);
        ctx.fillStyle = colors.body;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = colors.outline;
        ctx.stroke();
        mast(ctx, -1, 16);
        ctx.beginPath();
        ctx.arc(0, -5.5, 2.6, 0, Math.PI*2);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = colors.g;
        ctx.stroke();
    },
    // W5, the end of the shunting limit: a white half circle on a short pole, the round side looks away from the station
    shuntingLimit(ctx){
        ctx.beginPath();
        ctx.arc(0, 1, 6, Math.PI, 0);
        ctx.closePath();
        ctx.fillStyle = colors.w;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = colors.body;
        ctx.stroke();
        mast(ctx, 1, 9);
    },
    // A tall white board on a short pole with diagonal black stripes, the number of them (3 to 1) is in the state (3 when it has none)
    w11a(ctx, state){
        const stripes = Number.parseInt(state) || 3;
        ctx.beginPath();
        ctx.roundRect(-3.5, -13, 7, 23, 1);
        ctx.fillStyle = colors.w;
        ctx.fill();
        ctx.lineWidth = 0.8;
        ctx.strokeStyle = colors.body;
        ctx.stroke();
        ctx.save();
        ctx.clip(); // the board is still the current path
        ctx.lineCap = 'butt';
        ctx.lineWidth = 2.4;
        for(let i=0; i<stripes; i++){
            const middle = -1.5 + (i - (stripes-1)/2)*6;
            ctx.beginPath();
            ctx.moveTo(-4, middle + 3.5);
            ctx.lineTo(4, middle - 3.5);
            ctx.stroke();
        }
        ctx.restore();
        mast(ctx, 10, 16);
    },
    // Z1: a small black square board with a white circle in it and a fat black minus inside the circle, on a short pole
    z1(ctx){
        ctx.beginPath();
        ctx.roundRect(-6, -8, 12, 12, 1);
        ctx.fillStyle = colors.body;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = colors.outline;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, -2, 4.4, 0, Math.PI*2);
        ctx.fillStyle = colors.w;
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(-3, -2);
        ctx.lineTo(3, -2);
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'butt';
        ctx.strokeStyle = colors.body;
        ctx.stroke();
        mast(ctx, 4, 12);
    },
    // D1: a red horizontal bar with a thin white outline, on a short pole
    d1(ctx){
        ctx.beginPath();
        ctx.roundRect(-6, -3, 12, 6, 0.8);
        ctx.fillStyle = colors.r;
        ctx.fill();
        ctx.lineWidth = 0.8;
        ctx.strokeStyle = colors.outline;
        ctx.stroke();
        mast(ctx, 3, 12);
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
