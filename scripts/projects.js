(() => {
  const containers = [
    document.getElementById("project-grid"),
    document.getElementById("home-project-grid")
  ].filter(Boolean);

  if (containers.length === 0) {
    return;
  }

  const projects = [
    {
      title: "Capstone | Incubix Sensor Package Mounting via Drone",
      description: "OpenCV lane extraction + ROS 2 LiDAR integration.",
      tags: ["Robotics", "OpenCV", "ROS 2", "LiDAR", "Perception"],
      meta: "University of Colorado Boulder",
      cta: { href: "project-incubix.html", label: "View Project Page" }
    },
    {
      title: "Solo Project | Robotics Reinforcement Learning",
      description: "Deep RL locomotion for Cassie with push recovery.",
      tags: ["Deep RL", "NVIDIA Isaac Sim", "Locomotion", "Simulation", "Controls"],
      meta: "Independent Research",
      cta: { href: "project-cassie-rl.html", label: "View Project Page" }
    },
    {
      title: "Course Team Project | Robotics Autonomy Stack",
      description: "TIAGo SLAM, vision, and RRT navigation in Webots.",
      tags: ["Webots", "SLAM", "OpenCV", "RRT", "Path Planning"],
      meta: "University of Colorado Boulder",
      cta: { href: "project-tiago-autonomy.html", label: "View Project Page" }
    },
    {
      title: "BlackHoleSim",
      description: "GPU black hole raytracing with interactive lensing.",
      tags: ["Python", "ModernGL", "GLSL", "Simulation"],
      meta: "Personal Project",
      path: "BlackHoleSim/",
      cta: { href: "lab.html", label: "Open Black Hole Lab" }
    },
    {
      title: "Course Project | AI Snake Game",
      description: "Python RL Snake agent with Q-table policy learning.",
      tags: ["Python", "Pygame", "Q-Learning", "Reinforcement Learning", "A*"],
      meta: "University of Colorado Boulder",
      path: "Snake/",
      cta: { href: "project-snake-ai.html", label: "View Project Page" }
    }
  ];

  const CARD_DESC_LIMIT = 60;
  const truncate = (text, limit = CARD_DESC_LIMIT) => {
    if (!text || text.length <= limit) {
      return text;
    }
    return `${text.slice(0, Math.max(0, limit - 1)).trimEnd()}\u2026`;
  };

  const make = (tagName, className, text) => {
    const node = document.createElement(tagName);
    if (className) {
      node.className = className;
    }
    if (text) {
      node.textContent = text;
    }
    return node;
  };

  const renderProjects = (container) => {
    container.innerHTML = "";

    projects.forEach((project) => {
      const card = make("article", "project-card");
      const heading = make("h3", "", project.title);
      const desc = make("p", "", truncate(project.description));
      const tagRow = make("div", "tag-row");
      project.tags.forEach((tag) => {
        tagRow.appendChild(make("span", "tag", tag));
      });

      card.appendChild(heading);
      card.appendChild(desc);
      card.appendChild(tagRow);

      if (project.meta) {
        card.appendChild(make("p", "project-meta", project.meta));
      }
      if (project.path) {
        card.appendChild(make("p", "path", project.path));
      }

      if (project.cta) {
        const link = make("a", "btn btn-ghost", project.cta.label);
        link.href = project.cta.href;
        link.setAttribute("data-nav-link", "true");
        card.appendChild(link);
      }

      container.appendChild(card);
    });
  };

  containers.forEach((container) => {
    renderProjects(container);
  });
})();
