/**
 * Whether a canvas pointer gesture (box draw, move, resize, vertex drag) is in
 * progress. The global shortcuts stay quiet while it is. Set by the gesture
 * hooks, which clear it on every way a gesture can end.
 */
let active = false;

export const setGestureActive = (value: boolean) => {
  active = value;
};

export const gestureIsActive = () => active;
