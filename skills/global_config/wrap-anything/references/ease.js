function linear(t) {
  return t
}

function easeInSine(t) {
  return 1 - Math.cos(t * Math.PI * 0.5);
}

function easeOutSine(t) {
  return Math.sin(t * Math.PI * 0.5);
}

function easeInOutSine(t) {
  return -0.5 * (Math.cos(t * Math.PI) - 1);
}

function easeInQuad(t) {
  return t ** 2;
}

function easeOutQuad(t) {
  return 1 - Math.abs((t - 1) ** 2);
}

function easeInOutQuad(t) {
  return t < 0.5
    ? (t * 2) ** 2 * 0.5
    : (1 - Math.abs(((t * 2) - 2) ** 2)) * 0.5 + 0.5
}

function easeInCubic(t) {
  return t ** 3;
}

function easeOutCubic(t) {
  return 1 - Math.abs((t - 1) ** 3);
}

function easeInOutCubic(t) {
  return t < 0.5
    ? (t * 2) ** 3 * 0.5
    : (1 - Math.abs(((t * 2) - 2) ** 3)) * 0.5 + 0.5;
}

function easeInQuart(t) {
  return t ** 4;
}

function easeOutQuart(t) {
  return 1 - Math.abs((t - 1) ** 4);
}

function easeInOutQuart(t) {
  return t < 0.5
    ? (t * 2) ** 4 * 0.5
    : (1 - Math.abs(((t * 2) - 2) ** 4)) * 0.5 + 0.5;
}

function easeInQuint(t) {
  return t ** 5;
}

function easeOutQuint(t) {
  return 1 - Math.abs((t - 1) ** 5);
}

function easeInOutQuint(t) {
  return t < 0.5
    ? (t * 2) ** 5 * 0.5
    : (1 - Math.abs(((t * 2) - 2) ** 5)) * 0.5 + 0.5;
}

function easeInExpo(t) {
  return t === 0 ? 0 : 2 ** (10 * (t - 1));
}

function easeOutExpo(t) {
  return t === 1 ? 1 : 1 - 2 ** (-10 * t);
}

function easeInOutExpo(t) {
  return t === 0 || t === 1
    ? t
    : t < 0.5
      ? 0.5 * (2 ** (10 * 2 * (t - 0.5)))
      : 0.5 * (2 - Math.abs(2 ** (-10 * 2 * (t - 0.5))));
}

function easeInCirc(t) {
  return Math.abs(Math.sqrt(1 - (t ** 2)) - 1);
}

function easeOutCirc(t) {
  return Math.sqrt(1 - ((t - 1) ** 2));
}

function easeInOutCirc(t) {
  return t < 0.5
    ? -0.5 * (Math.sqrt(1 - (2 * t) ** 2) - 1)
    : 0.5 * (Math.sqrt(1 - (2 * t - 2) ** 2) + 1);
}

function easeInElastic(t, magnitude = 0.7) {
  if (t === 0 || t === 1) {
    return t;
  }

  const scaledTime = t - 1;

  const p = 1 - magnitude;
  const s = p / (2 * Math.PI) * Math.asin(1);

  return -1 * 2 ** (10 * scaledTime )
    * Math.sin((scaledTime - s)
    * (2 * Math.PI) / p);
}

function easeOutElastic(t, magnitude = 0.7) {
  const p = 1 - magnitude;
  const scaledTime = t * 2;

  if ( t === 0 || t === 1 ) {
    return t;
  }

  const s = p / (2 * Math.PI) * Math.asin(1);
  return 2 ** (-10 * scaledTime)
    * Math.sin((scaledTime - s)
    * (2 * Math.PI) / p) + 1;
}

function easeInOutElastic(t, magnitude = 0.65) {
  const p = 1 - magnitude;

  if (t === 0 || t === 1) {
    return t;
  }

  const scaledTime = t * 2;
  const scaledTime1 = scaledTime - 1;

  const s = p / (2 * Math.PI) * Math.asin(1);

  if (scaledTime < 1) {
    return -0.5 * (
        Math.pow( 2, 10 * scaledTime1 ) *
        Math.sin( ( scaledTime1 - s ) * ( 2 * Math.PI ) / p )
    );
  }

  return (Math.pow(2, -10 * scaledTime1)
    * Math.sin((scaledTime1 - s) * (2 * Math.PI) / p) * 0.5) + 1;
}
