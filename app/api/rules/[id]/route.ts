import { destinationRoute, sql } from "@/lib/destination-routes";
import { isId } from "@/lib/destinations";
import { archiveRule, setRuleActive, updateRule } from "@/lib/rules";

type Context = { params: Promise<{ id: string }> };

// A body of just { active } pauses or resumes the rule; anything else edits it.
export async function PATCH(request: Request, { params }: Context) {
  const { id } = await params;
  return destinationRoute(request, async (userId, body) => {
    if (!isId(id)) return null;
    return "active" in body && Object.keys(body).length === 1 ? setRuleActive(sql, userId, id, body.active) : updateRule(sql, userId, id, body);
  });
}

export async function DELETE(request: Request, { params }: Context) {
  const { id } = await params;
  return destinationRoute(request, async (userId) => (isId(id) ? archiveRule(sql, userId, id) : null));
}
