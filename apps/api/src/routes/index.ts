import { Router, type IRouter } from "express";
import healthRouter from "./health";
import workspaceRouter from "./workspace";
import dashboardRouter from "./dashboard";
import applicationsRouter from "./applications";
import documentsRouter from "./documents";
import libraryRouter from "./library";
import importsRouter from "./imports";
import storageRouter from "./storage";

const router: IRouter = Router();

router.use(healthRouter);
router.use(workspaceRouter);
router.use(dashboardRouter);
router.use(applicationsRouter);
router.use(documentsRouter);
router.use(libraryRouter);
router.use(importsRouter);
router.use(storageRouter);

export default router;
