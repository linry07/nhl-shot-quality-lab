"""Rink coordinate conversion used later for the clickable shot builder.

Coordinates are attack-normalized in feet, shooting toward the goal at x=89,
y=0. Restrict the first interactive builder to x<=89 (not behind the goal).
NHL ice is 200 x 85 ft; half-width is 42.5 ft.
"""

from math import atan2, degrees, hypot

GOAL_X = 89.0
HALF_WIDTH = 42.5


def shot_geometry(x: float, y: float) -> tuple[float, float]:
    if not (25 <= x <= GOAL_X and -HALF_WIDTH <= y <= HALF_WIDTH):
        raise ValueError("Select a point in the offensive zone, in front of the goal line")
    distance = hypot(GOAL_X - x, y)
    if distance < 1.0:
        raise ValueError("Select a shot point at least 1 foot from the center of the goal")
    angle = degrees(atan2(abs(y), GOAL_X - x))
    return distance, angle
