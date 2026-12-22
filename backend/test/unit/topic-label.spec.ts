import { partLabel } from "../../src/learning/generation/topic-planner";

describe("topic label of a transcript part", () => {
  it("is made of subject words, never of spoken filler", () => {
    const said = "so then like we have a point, then like you have the point and then like the tangent";
    expect(partLabel(said)).toBe("Point, tangent");
  });
});
