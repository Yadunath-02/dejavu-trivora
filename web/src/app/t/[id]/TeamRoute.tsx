"use client";
import { useParams } from "next/navigation";
import TeamApp from "@/components/TeamApp";

export default function TeamRoute() {
  const params = useParams<{ id: string }>();
  if (!params?.id) return null;
  return <TeamApp teamId={params.id} />;
}
