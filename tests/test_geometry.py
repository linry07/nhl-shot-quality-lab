from math import isclose
import pytest
from nhl_shot_quality.geometry import shot_geometry


def test_straight_ahead():
    distance, angle = shot_geometry(69, 0)
    assert isclose(distance, 20)
    assert isclose(angle, 0)


def test_shot_angle_increases_off_center():
    _, center_angle = shot_geometry(69, 0)
    distance, angled = shot_geometry(69, 20)
    assert distance > 20
    assert angled > center_angle


def test_left_and_right_are_symmetric():
    assert shot_geometry(65, 15) == shot_geometry(65, -15)


@pytest.mark.parametrize("x,y", [(90, 0), (15, 0), (80, 43), (80, -43), (89, 0)])
def test_out_of_builder_zone(x, y):
    with pytest.raises(ValueError):
        shot_geometry(x, y)
