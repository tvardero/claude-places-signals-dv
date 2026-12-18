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
    abs: 'Automatic block signal',
    absS1a: 'Automatic block signal (with S1a)',
    absLast: 'Automatic block signal (last, W18)',
    absS1aLast: 'Automatic block signal (with S1a, last, W18)',
    departureRepeater: 'Departure repeater signal',
    wrongSideLeft: 'Wrong side signal (placed on the left)',
    wrongSideRight: 'Wrong side signal (placed on the right)',
};

/** States an icon can show, for the types that have more than one: repeaters show their number */
export const signalStates = {
    repeater: ['I', 'II', 'III'],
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
 * @param {string} lamps Lamp letters, top to bottom
 * @param {number} top Top edge of the plate
 * @param {string} [lit] If given, only the lamp with this letter is lit, the rest are dark
 * @returns {number} Bottom edge of the plate
 */
function head(ctx, lamps, top, lit){
    const spacing = 4, radius = 1.7;
    const height = lamps.length * spacing + 2;
    ctx.beginPath();
    ctx.roundRect(-3.6, top, 7.2, height, 2);
    ctx.fillStyle = colors.body;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = colors.outline;
    ctx.stroke();
    [...lamps].forEach((lamp, i) => {
        ctx.beginPath();
        ctx.arc(0, top + 1 + spacing*(i + 0.5), radius, 0, Math.PI*2);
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

/** A signal that stands on the other side of the track than usual: a black triangle on a white plate, on a very short pole.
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

const painters = {
    // Five lamps, the speed bars (yellow, green) under the head tell the speed the next block allows
    entry(ctx){
        label(ctx, 'ENTRY', -13);
        const bottom = head(ctx, 'gyryw', -10);
        ctx.fillStyle = colors.y;
        ctx.fillRect(-2.5, bottom + 1.5, 5, 2);
        ctx.fillStyle = colors.g;
        ctx.fillRect(-2.5, bottom + 4, 5, 2);
    },
    exit(ctx){
        label(ctx, 'EXIT', -13);
        const bottom = head(ctx, 'gyryw', -10);
        mast(ctx, bottom, 16);
    },
    // Repeats the signal ahead, the number tells which repeater of the (up to three) it is
    repeater(ctx, state){
        label(ctx, 'REPEAT', -14);
        const bottom = head(ctx, 'ygw', -11);
        mast(ctx, bottom, bottom + 2);
        label(ctx, state ?? 'I', bottom + 8, 8);
    },
    distant(ctx){
        label(ctx, 'DIST', -13);
        const bottom = head(ctx, 'gy', -8);
        mast(ctx, bottom, 16);
    },
    // On a pole
    bigShunting(ctx){
        const bottom = head(ctx, 'bw', -8);
        mast(ctx, bottom, 16);
    },
    // The same, low, without a pole
    smallShunting(ctx){
        head(ctx, 'bw', -5);
    },
    abs(ctx){
        label(ctx, 'ABS', -13);
        const bottom = head(ctx, 'gry', -10);
        mast(ctx, bottom, 16);
    },
    // The same with a fourth lamp, a red one at the bottom (S1a)
    absS1a(ctx){
        label(ctx, 'ABS', -15);
        const bottom = head(ctx, 'gryr', -12);
        mast(ctx, bottom, 16);
    },
    absLast(ctx){
        painters.abs(ctx);
        w18(ctx, 5);
    },
    absS1aLast(ctx){
        painters.absS1a(ctx);
        w18(ctx, 7);
    },
    // A hollow green circle on a backboard, on a pole
    departureRepeater(ctx){
        ctx.beginPath();
        ctx.roundRect(-4.5, -8, 9, 9, 1.5);
        ctx.fillStyle = colors.body;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = colors.outline;
        ctx.stroke();
        mast(ctx, 1, 16);
        ctx.beginPath();
        ctx.arc(0, -3.5, 2.6, 0, Math.PI*2);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = colors.g;
        ctx.stroke();
    },
    wrongSideLeft(ctx){
        wrongSide(ctx, -1);
    },
    wrongSideRight(ctx){
        wrongSide(ctx, 1);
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
