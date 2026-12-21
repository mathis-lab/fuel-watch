import { ArrowDown, ArrowUpRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { HomeQuery, ProjectStatus } from "@/gql/graphql";
import { skillLabels, statusLabels } from "@/lib/labels";
import { cn } from "@/lib/utils";

type Project = HomeQuery["projects"][number];

const statusDot: Record<ProjectStatus, string> = {
  EN_LIGNE: "bg-success",
  EN_CONSTRUCTION: "bg-warning",
  PREVU: "bg-muted-foreground/50",
};

function SkillMeter({ label, level }: { label: string; level: number }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      {label}
      <span className="inline-flex gap-0.5" aria-label={`${label} : ${level} sur 3`}>
        {[1, 2, 3].map((i) => (
          <span
            key={i}
            className={cn("size-1.5 rounded-full", i <= level ? "bg-foreground" : "bg-border")}
          />
        ))}
      </span>
    </span>
  );
}

export function ProjectCard({ project }: { project: Project }) {
  return (
    <Card className="h-full" data-testid={`project-${project.slug}`}>
      <CardHeader>
        <CardTitle className="text-lg">{project.name}</CardTitle>
        <CardDescription>{project.tagline}</CardDescription>
        <CardAction>
          <Badge variant="outline">
            <span className={cn("size-2 rounded-full", statusDot[project.status])} />
            {statusLabels[project.status]}
          </Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4">
        <p className="text-sm leading-relaxed">{project.pitch}</p>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          {project.highlights.map((h) => (
            <li key={h}>{h}</li>
          ))}
        </ul>
        <div className="mt-auto flex flex-wrap gap-x-4 gap-y-1">
          {project.skills.map((s) => (
            <SkillMeter key={s.skill} label={skillLabels[s.skill]} level={s.level} />
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {project.stack.map((tech) => (
            <Badge key={tech} variant="secondary">
              {tech}
            </Badge>
          ))}
        </div>
      </CardContent>
      {project.links.length > 0 && (
        <CardFooter className="gap-2">
          {project.links.map((link) => (
            <Button key={link.url} variant="outline" size="sm" asChild>
              <a
                href={link.url}
                {...(link.url.startsWith("#") ? {} : { target: "_blank", rel: "noreferrer" })}
              >
                {link.label}
                {link.url.startsWith("#") ? <ArrowDown /> : <ArrowUpRight />}
              </a>
            </Button>
          ))}
        </CardFooter>
      )}
    </Card>
  );
}
