import React from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';

import { routes } from '@routes';

// The browser's router, in a module of its own: creating it reads the address
// bar, so whatever needs only the route table does not have to load it.
const router = createBrowserRouter(routes);

const AppRouter: React.FC = () => <RouterProvider router={router} />;

export default AppRouter;
