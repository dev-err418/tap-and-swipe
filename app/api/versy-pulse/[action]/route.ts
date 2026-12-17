// Retired login and callback endpoints. Only the analytics Worker handles authentication.
export function GET() {
  return new Response(null, { status: 404 });
}
